import { fileURLToPath } from "node:url";
import { ArnFormat, Stack, StackProps, RemovalPolicy, CfnOutput, Duration } from "aws-cdk-lib";
import { Construct } from "constructs";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import type * as s3 from "aws-cdk-lib/aws-s3";
import { NodejsFunction, type NodejsFunctionProps } from "aws-cdk-lib/aws-lambda-nodejs";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { EDGE_THROTTLE, FLOCI_PORT, type StageConfig } from "./config.js";
import { addAuth, type Auth } from "./auth.js";
import { addRooms } from "./rooms.js";
import { addLive } from "./live.js";
import { addChat } from "./chat.js";
import { addFiles } from "./files.js";
import { addThreads } from "./threads.js";
import { addGames } from "./games.js";
import { addRuns } from "./runs.js";
import { addStream } from "./stream.js";
import { addConnections } from "./connections.js";
import { addMcpConnections } from "./mcp-connections.js";
import { addMcpServer } from "./mcp-server.js";
import { addOAuth } from "./oauth.js";
import { addSandbox } from "./sandbox.js";
import { addMedia } from "./media.js";
import { addSchedules } from "./schedules.js";
import { addSkills } from "./skills.js";
import { addSkillsLibrary } from "./skills-library.js";
import { addAgents } from "./agents.js";
import { addOps } from "./ops.js";
import { addWeb, WEB_BUILD, type WebBuild } from "./web.js";

/** Path to a handler file in services/src */
const servicePath = (file: string) =>
  fileURLToPath(new URL(`../../services/src/${file}`, import.meta.url));

/** Floci serves each API on its own host; the amazonaws.com URLs CloudFormation reports don't resolve locally. */
const flociApiHost = (apiId: string) => `${apiId}.execute-api.localhost.floci.io:${FLOCI_PORT}`;

/** One JSON line per request, so Logs Insights can filter on any field. */
const ACCESS_LOG_FORMAT = JSON.stringify({
  requestId: "$context.requestId", ip: "$context.identity.sourceIp", requestTime: "$context.requestTime",
  routeKey: "$context.routeKey", status: "$context.status", responseLength: "$context.responseLength",
  authorizerError: "$context.authorizer.error", integrationError: "$context.integrationErrorMessage",
});

/** What `addFunction` takes: the function's own settings, and whether it may read and write the table. */
type FunctionOptions = Partial<NodejsFunctionProps> & { tableAccess?: boolean };

export interface CoreStackProps extends StackProps {
  config: StageConfig;
  /** The OpenNext build the aws site ships. */
  webBuild?: WebBuild;
}

/** The app's long-lived stack: the table, auth, the HTTP API and the Lambdas behind it. */
export class CoreStack extends Stack {
  readonly table: dynamodb.Table;
  readonly api: apigwv2.HttpApi;
  readonly stageConfig: StageConfig;
  readonly auth: Auth;
  readonly live: ReturnType<typeof addLive>;
  readonly runs: ReturnType<typeof addRuns>;
  /** The push worker, which every Lambda that has something to notify invokes. */
  readonly push: NodejsFunction;
  /** Where browsers open the live socket. */
  readonly wsUrl: string;
  /** Where MCP clients reach the OAuth and MCP endpoints: the issuer, and the base of the resource `/mcp`. */
  readonly publicApiUrl: string;
  /** For users' data and hand-set keys: on AWS they outlive a stack delete, since nothing could bring them back. */
  readonly userDataRemoval: RemovalPolicy;

  constructor(scope: Construct, id: string, props: CoreStackProps) {
    super(scope, id, props);
    this.stageConfig = props.config;
    const { prefix, isLocal } = props.config;
    this.userDataRemoval = isLocal ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN;

    // Single-table design: every entity lives in this one table, and gsi1 serves the lookups by user.
    this.table = new dynamodb.Table(this, "Main", {
      tableName: `${prefix}-main`,
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      stream: dynamodb.StreamViewType.NEW_IMAGE,
      // On AWS point-in-time recovery can also undo a bad write.
      removalPolicy: this.userDataRemoval,
      ...(!isLocal && { pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true } }),
    });
    this.table.addGlobalSecondaryIndex({
      indexName: "gsi1",
      partitionKey: { name: "gsi1pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "gsi1sk", type: dynamodb.AttributeType.STRING },
    });

    this.api = new apigwv2.HttpApi(this, "Api", { apiName: `${prefix}-api` });
    if (!isLocal) {
      // HttpApi takes no options for the default stage it creates, so these are set on its CloudFormation resource.
      const stage = this.api.defaultStage!.node.defaultChild as apigwv2.CfnStage;
      stage.defaultRouteSettings = { throttlingRateLimit: EDGE_THROTTLE.rateLimit, throttlingBurstLimit: EDGE_THROTTLE.burstLimit };
      stage.accessLogSettings = {
        destinationArn: this.logGroup("ApiAccessLogs", `/aws/apigateway/${prefix}-api`).logGroupArn, format: ACCESS_LOG_FORMAT,
      };
    }
    this.publicApiUrl = isLocal ? `http://${flociApiHost(this.api.apiId)}` : props.config.mcpBaseUrl!;
    this.auth = addAuth(this);
    this.route("GET", "/health", this.addFunction("health", "health.ts"), { public: true });
    this.live = addLive(this);
    this.wsUrl = isLocal ? `ws://${this.flociWsEndpoint()}` : this.live.stage.url;
    this.allowBroadcast(this.live.liveFn);
    addRooms(this);
    const files = addChat(this);
    this.runs = addRuns(this);
    addGames(this, this.runs.modelKeys);
    addSandbox(this, this.runs.runFn);
    addFiles(this, files);
    addSkills(this, files);
    addSkillsLibrary(this, files);
    this.push = addMedia(this, files);
    // Whatever posts a message (a mention), ends a run or asks for an approval queues a push.
    this.allowPush(this.live.liveFn);
    this.allowPush(this.runs.runFn);
    // A message sent in a thread over the socket starts or steers its run.
    this.allowRunStart(this.live.liveFn);
    // A stop wakes a run waiting on an approval, as do a decision and a room archive through the API; a run that finds
    // its approval already decided, or a stop or archive already in place, wakes itself.
    this.allowRunCallback(this.live.liveFn);
    this.allowRunCallback(this.runs.runFn);
    const { streamUrl, functionUrl } = addStream(this);
    addThreads(this, streamUrl);
    addConnections(this);
    addMcpConnections(this);
    addOAuth(this);
    addMcpServer(this, files);
    addAgents(this, addSchedules(this));
    if (props.config.prod) addWeb(this, props.config.prod, props.webBuild ?? WEB_BUILD, functionUrl);

    new CfnOutput(this, "ApiUrl", { value: this.api.apiEndpoint });
    new CfnOutput(this, "WsUrl", { value: this.wsUrl });
    new CfnOutput(this, "TableName", { value: this.table.tableName });
    new CfnOutput(this, "StreamUrl", { value: streamUrl });
    new CfnOutput(this, "McpBaseUrl", { value: this.publicApiUrl });
    if (props.config.prod) addOps(this, prefix, props.config.prod.alertEmail);
  }

  /**
   * One integration per function, shared by all its routes. A stack holds at most 500 resources, and an integration
   * per route would spend one on every route.
   */
  private readonly integrations = new Map<lambda.IFunction, HttpLambdaIntegration>();

  /** Adds a route; JWT-protected unless `public`. */
  route(method: string, path: string, fn: lambda.IFunction, opts: { public?: boolean } = {}) {
    let integration = this.integrations.get(fn);
    if (!integration) this.integrations.set(fn, integration = new HttpLambdaIntegration(`Int-${fn.node.id}`, fn));
    this.api.addRoutes({
      path,
      methods: [method as apigwv2.HttpMethod],
      integration,
      authorizer: opts.public ? undefined : this.auth.authorizer,
    });
  }

  /**
   * Lets `fn` post to open sockets (API Gateway's management API). POST only, where CDK's own grant allows every
   * method: nothing here reads a connection's details or closes one.
   */
  allowBroadcast(fn: NodejsFunction) {
    fn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["execute-api:ManageConnections"],
      resources: [this.formatArn({
        service: "execute-api", resource: this.live.wsApi.apiId, arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
        resourceName: `${this.live.stage.stageName}/POST/@connections/*`,
      })],
    }));
    fn.addEnvironment("WS_CALLBACK_URL", this.stageConfig.isLocal ? `http://${this.flociWsEndpoint()}` : this.live.stage.callbackUrl);
  }

  /** Lets `fn` start agent runs: an asynchronous invoke of the run function's alias. */
  allowRunStart(fn: NodejsFunction) {
    this.runs.alias.grantInvoke(fn);
    fn.addEnvironment("RUN_FN_NAME", this.runs.runFn.functionName);
    fn.addEnvironment("RUN_FN_QUALIFIER", this.runs.alias.aliasName);
  }

  /**
   * Lets `fn` wake a run that is waiting on a durable callback. A durable execution's ARN is the run function's
   * qualified ARN plus the execution's path, hence the `:*`. The ARN is built from the function's fixed name: the run
   * function wakes itself too, and its own `functionArn` in its own role policy would be a dependency cycle.
   */
  allowRunCallback(fn: NodejsFunction) {
    const arn = this.formatArn({
      service: "lambda", resource: "function", resourceName: `${this.stageConfig.prefix}-run`, arnFormat: ArnFormat.COLON_RESOURCE_NAME,
    });
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["lambda:SendDurableExecutionCallbackSuccess"], resources: [arn, `${arn}:*`] }));
  }

  /**
   * Lets `fn` queue a push: an asynchronous invoke of the push worker, so nothing waits on push services. It is called
   * by name, so the grant leaves out the versions and aliases CDK's grantInvoke adds.
   */
  allowPush(fn: NodejsFunction) {
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["lambda:InvokeFunction"], resources: [this.push.functionArn] }));
    fn.addEnvironment("PUSH_FN_NAME", this.push.functionName);
  }

  /** Where a Lambda finds the files bucket, and S3 as the browser reaches it for the links it signs. */
  filesEnvironment(files: s3.IBucket): Record<string, string> {
    const { s3PublicEndpoint } = this.stageConfig;
    return { FILES_BUCKET: files.bucketName, ...(s3PublicEndpoint && { S3_PUBLIC_ENDPOINT: s3PublicEndpoint }) };
  }

  /**
   * The site's public origins: the web gate accepts browser writes only from them, and a sign-in's return address must
   * be one of them, so its code can't be handed to another site.
   */
  siteOriginsEnvironment() {
    return { SITE_ORIGINS: this.stageConfig.siteOrigins.join(",") };
  }

  /** Floci serves a WebSocket API's sockets and management calls on the API's own host, with the stage as the path. */
  private flociWsEndpoint() {
    return `${flociApiHost(this.live.wsApi.apiId)}/${this.live.stage.stageName}`;
  }

  /**
   * A Lambda from services/src with STAGE and TABLE_NAME set; `props` overrides the defaults and adds environment
   * variables. Table read/write is opt-in, so each function gets least privilege. On AWS it logs to its own group, kept
   * for a month instead of Lambda's default of forever.
   */
  addFunction(name: string, entry: string, { tableAccess, ...props }: FunctionOptions = {}): NodejsFunction {
    const functionName = `${this.stageConfig.prefix}-${name}`;
    const fn = new NodejsFunction(this, `Fn-${name}`, {
      functionName,
      entry: servicePath(entry),
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 256,
      timeout: Duration.seconds(10),
      bundling: { minify: true },
      ...(!this.stageConfig.isLocal && { logGroup: this.logGroup(`Logs-${name}`, `/aws/lambda/${functionName}`) }),
      ...props,
      environment: { STAGE: this.stageConfig.stage, TABLE_NAME: this.table.tableName, ...props.environment },
    });
    if (tableAccess) this.table.grantReadWriteData(fn);
    return fn;
  }

  /**
   * A month of logs. The group goes with the stack: logs aren't users' data, and a group left behind would make the
   * next deploy fail on its name.
   */
  logGroup(id: string, logGroupName: string) {
    return new logs.LogGroup(this, id, { logGroupName, retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY });
  }
}
