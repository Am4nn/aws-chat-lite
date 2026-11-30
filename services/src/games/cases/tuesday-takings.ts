import type { CaseFile } from "../case.js";

export const tuesdayTakings: CaseFile = {
  id: "tuesday-takings",
  title: "The Tuesday Takings",
  intro:
    "Wednesday evening in Hollow Creek. Last night the post office takings vanished from the counter drawer: Ines locked up at half past seven, and at eight this morning the tin was gone. Someone also rubbed out a line in the parcel ledger. You're the new constable, and the town wants an answer before the clock strikes midnight.",
  timeline: [
    "19:30  Ines bands 42 crowns in Hollow Creek Post wrappers, puts the tin in the counter drawer and locks up.",
    "21:58  Theo, ashamed of an unpaid 6-crown parcel debt, starts texting Mara for the post office's spare key.",
    "22:10  He takes it himself from the hook by Mara's back door, texts her at 22:14 and deletes it at once.",
    '22:17  In the post office he rubs his line out of the ledger and writes "no entries" over it.',
    "22:35  He leaves the door on the latch and hangs the key back on the wrong hook.",
    "22:40  Old Pell, on his round, finds the door open and takes the tin.",
    '22:45  Pell burns the wrappers in his brazier and writes "P.O. locked ✓ 22:45" in his round book.',
  ].join("\n"),
  locations: [
    { id: "clockshop", name: "Mara's Clock Shop" },
    { id: "lantern", name: "The Lantern" },
    { id: "post", name: "The Post Office" },
    { id: "board", name: "The Notice Board" },
  ],
  residents: [
    {
      id: "theo",
      name: "Theo Bramble",
      location: "lantern",
      persona:
        "Theo Bramble keeps The Lantern, the tavern at the bottom of the street. Mid-thirties, warm, quick with a joke and a refill. When he's cornered he talks faster and gets friendlier, and steers the talk to the weather or the darts league. He's behind on money all over town and hates the thought that anyone knows.",
      knows: [
        "You closed The Lantern at ten on Tuesday night, as you always do.",
        'You owed the post office 6 crowns for parcels and couldn\'t pay. Ines had it in her ledger as "Theo B., parcel debt 6 crowns", and you were ashamed of it.',
        "From 21:58 you texted Mara, asking to borrow the post office's spare key. She never answered.",
        "At about 22:10 you took the spare key yourself from the hook by Mara's back door. At 22:14 you texted her to say so, then deleted the text straight away. At 22:16 you told her to forget it.",
        'At about 22:17 you let yourself into the post office, rubbed out your line in the ledger and wrote "no entries" over it.',
        "You left at 22:35 with the door on the latch, because the lock scrapes loudly and you didn't want the noise. You hung the key back on Mara's hook in the dark, and may have picked the wrong hook.",
        "You never opened the cash drawer and never saw the tin. You don't know who took it.",
        "You were in bed by about 22:45 and heard nothing.",
        "You're frightened that if you admit being in the post office, everyone will think you took the money.",
      ],
      claims: [
        { id: "theo-bed", text: "I closed up at ten and went straight to bed.", isLie: true, brokenBy: ["phone", "ledger"] },
        { id: "theo-tin", text: "I never touched the takings. Not a single crown.", isLie: false, brokenBy: [] },
      ],
      suggested: ["What time did you close up on Tuesday?", "Did you see anyone on the street that night?", "How's business at The Lantern?"],
      clearedBy: "d-debt",
    },
    {
      id: "mara",
      name: "Mara Quill",
      location: "clockshop",
      persona:
        "Mara Quill mends clocks and winds every public clock in Hollow Creek, the post office's included. In her fifties, precise and dry, a little deaf in one ear from years of chimes. She answers exactly the question asked and no more, and she notices small things out of place.",
      knows: [
        "You keep the post office's spare key on a hook by your back door, because you wind the post office clock every Monday. Half the street knows it hangs there, and you never lock the back door.",
        "On Tuesday you were asleep upstairs by ten. Your phone was on the workbench downstairs, and you heard nothing.",
        "This morning you found texts from Theo sent between 21:58 and 22:16, one of them deleted at 22:14. You never answered and don't know what the deleted one said.",
        "This morning the spare key was back, but on the wrong hook, under the tag for the church tower key. You always hang it on the left.",
        "You like Theo. You think he's careless, not a thief.",
        "Old Pell passes your shop on his round every night with his lamp.",
      ],
      claims: [
        { id: "mara-asleep", text: "I was asleep upstairs by ten. I didn't hear a thing.", isLie: false, brokenBy: [] },
        { id: "mara-door", text: "Anyone could have lifted that key. My back door is never locked.", isLie: false, brokenBy: [] },
      ],
      suggested: ["Who has a key to the post office?", "Where were you on Tuesday night?", "Has anything in your shop been moved?"],
      clearedBy: "d-debt",
    },
    {
      id: "ines",
      name: "Ines Marlow",
      location: "post",
      persona:
        "Ines Marlow has run the post office for twenty years. Brisk, proud and tidy to a fault, with the neatest handwriting in town. The theft feels like a personal insult, and she is short with anyone who hints she was careless.",
      knows: [
        "On Tuesday at 19:30 you counted the day's takings, 42 crowns, and put them in the tin in the counter drawer.",
        "You locked the front door at 19:30 and spent the evening at home with your sister. The drawer has no lock of its own; the front door is the lock.",
        "Only two keys open the post office: yours, which never leaves your ring, and the spare at Mara's clock shop.",
        "At eight this morning the drawer was shut, with no marks on it, and the tin was gone.",
        'Someone rubbed out the last line on Tuesday\'s page of the parcel ledger and wrote "no entries" over it. It isn\'t your hand, and you can\'t remember which small account was on that line.',
      ],
      claims: [
        { id: "ines-locked", text: "I put 42 crowns in the drawer and locked the door at half past seven.", isLie: false, brokenBy: [] },
        { id: "ines-keys", text: "There are two keys: mine, and the spare at Mara's.", isLie: false, brokenBy: [] },
      ],
      suggested: ["What exactly was taken?", "Who has keys to the post office?", "Did you notice anything odd this morning?"],
      clearedBy: "d-open",
    },
    {
      id: "pell",
      name: "Old Pell",
      location: "board",
      persona:
        "Old Pell has walked Hollow Creek's night round for thirty years with a lamp and a round book, and ends every round warming his hands by the notice board. In his seventies, slow-spoken and gruff, proud of never missing a night. His pension doesn't stretch to coal this winter, and he'd rather freeze than say so. He speaks in short, certain sentences and leans on his years of service.",
      knows: [
        "Every night you walk the round: the clock shop, The Lantern, the post office, then back to the notice board, where you keep a scrap-wood fire going. You tick each place in your round book with the time.",
        "On Tuesday at about 22:40 you found the post office door on the latch. You went in. The cash drawer slid open without a fight and the tin was inside.",
        'You took the tin: 42 crowns in paper wrappers printed "Hollow Creek Post". You burned the wrappers in your brazier and hid the coins in a cocoa tin under a floorboard in your watch hut.',
        'At 22:45 you wrote "P.O. locked ✓ 22:45" in your round book, though you locked nothing. You have no key.',
        "You didn't see who left the door open.",
        "Nobody knows you're short of money. You will not admit taking the tin. If you're shown proof the door was open, admit only that you pulled it shut and ticked the book out of habit.",
      ],
      claims: [
        { id: "pell-locked", text: "I checked the post office at 22:45. Locked tight.", isLie: true, brokenBy: ["latch"] },
        { id: "pell-round", text: "Thirty years, and I've never missed a night on my round.", isLie: false, brokenBy: [] },
      ],
      suggested: ["Did you walk your round on Tuesday?", "Did you see anyone out late?", "What do you write in your round book?"],
    },
  ],
  clues: [
    {
      id: "phone",
      title: "Mara's phone",
      kind: "message",
      foundAt: "clockshop",
      body: 'Left on the workbench. Texts from Theo on Tuesday night: 21:58 "you still up? need to borrow the post office key tonight" · 22:05 "ledger thing. tell you tomorrow" · 22:14 This message was deleted · 22:16 "forget it. don\'t tell Ines I asked". Mara never replied.',
    },
    {
      id: "hook",
      title: "The spare key",
      kind: "object",
      foundAt: "clockshop",
      body: "The post office's spare key hangs by Mara's back door on the wrong hook, under the tag for the church tower. Mara always hangs it on the left.",
    },
    {
      id: "ledger",
      title: "The parcel ledger",
      kind: "document",
      foundAt: "post",
      body: 'Tuesday\'s last line is rubbed out and written over as "no entries", in a hand that isn\'t Ines\'s. The desk stamp beside it was last pressed at 22:17. Under the lamp the old pencil still shows: "Theo B., parcel debt 6 crowns".',
    },
    {
      id: "drawer",
      title: "The cash drawer",
      kind: "object",
      foundAt: "post",
      body: "The tin that held Tuesday's takings is gone. The drawer has no lock, and there isn't a scratch on it or on the door frame.",
    },
    {
      id: "roundbook",
      title: "Pell's round book",
      kind: "document",
      foundAt: "board",
      body: "Tuesday night, in Old Pell's square capitals: Clock shop ✓ 22:20 · Lantern ✓ 22:30 · P.O. locked ✓ 22:45.",
    },
    {
      id: "wrappers",
      title: "The brazier's ash",
      kind: "object",
      unlockedBy: [{ claimBroken: "pell-locked" }],
      body: 'Rattled, Old Pell kicks his brazier and the ash spills out: the curled ends of paper bands, half-burned. One still reads "…ow Creek Po…".',
    },
    {
      id: "latch",
      title: "Theo's confession",
      kind: "testimony",
      unlockedBy: [{ claimBroken: "theo-bed" }],
      body: 'Theo: "All right. I took Mara\'s spare and let myself into the post office to rub my 6 crowns out of the ledger. I left at 22:35 with the door on the latch, because the lock scrapes. I never opened the drawer."',
    },
    {
      id: "banding",
      title: "Ines's count",
      kind: "testimony",
      unlockedBy: [{ present: "drawer", to: "ines" }, { present: "wrappers", to: "ines" }],
      body: 'Ines: "42 crowns at 19:30, every coin banded in our own wrappers, Hollow Creek Post printed on each band. Used bands go back in my drawer; not one ever leaves this office."',
    },
  ],
  links: [
    {
      id: "d-debt",
      clues: ["phone", "ledger"],
      text: "Theo was up after ten asking for the post office key, and the only line changed in the ledger is his own 6-crown debt. Theo's secret was the debt, not the money. Mara never answered him: the key was taken without her.",
    },
    {
      id: "d-open",
      clues: ["latch", "drawer"],
      text: "From 22:35 the post office stood on the latch, and the drawer wasn't forced. Whoever took the tin walked in through Theo's open door. Ines has her own key and locked up at 19:30; she never needed an open door.",
    },
    {
      id: "d-pell-lied",
      clues: ["roundbook", "latch"],
      text: 'Pell ticked the post office "locked" at 22:45, but Theo left it on the latch at 22:35 and Pell has no key. Pell stood at an open door and wrote that it was shut.',
    },
    {
      id: "d-banding",
      clues: ["wrappers", "banding"],
      text: "Ines banded the takings in Hollow Creek Post paper, and those bands are half-burned in Pell's brazier. The money went through Pell's hands.",
    },
  ],
  culprit: "pell",
  proofSets: [["d-pell-lied", "d-banding"]],
  hidden: [
    { phrase: "brazier", safeAfter: "wrappers" },
    { phrase: "burn", safeAfter: "wrappers" },
    { phrase: "on the latch", safeAfter: "latch" },
    { phrase: "debt", safeAfter: "ledger" },
  ],
};
