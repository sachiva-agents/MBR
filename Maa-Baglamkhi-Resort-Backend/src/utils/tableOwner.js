const db = require("../config/db");
const { namesMatch } = require("./requestActor");

// Check both records because an order may predate the active POS token.
module.exports = async function tableOwnedByAnotherWaiter(table, actor) {
  const [owners] = await db.query(
    "(SELECT waiter_name FROM tokens WHERE table_number=? AND status='active' ORDER BY id DESC LIMIT 1) " +
    "UNION ALL (SELECT waiter_name FROM orders WHERE table_number=? AND status='pending' ORDER BY id DESC LIMIT 1)",
    [table, table]
  );
  return owners.some(row => row.waiter_name && !namesMatch(row.waiter_name, actor.name));
};
