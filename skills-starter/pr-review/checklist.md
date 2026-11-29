# Review checklist

- **Does it do what the description says?** Nothing missing, nothing unrelated mixed in.
- **Correctness:** edge cases (empty, missing, very large, concurrent), error paths, off-by-one.
- **Tests:** the change is tested; the tests would fail without it.
- **Security:** no secrets in code or logs; input from users or other systems is validated; permissions are checked.
- **Data:** migrations and schema changes are backward compatible; nothing is deleted without a way back.
- **Readability:** names say what things are; comments explain why, not what.
- **Dead code:** no leftovers, debug prints or commented-out blocks.
