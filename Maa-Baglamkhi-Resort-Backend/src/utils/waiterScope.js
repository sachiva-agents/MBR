// Gate reads and mutations with the same visit identity, including concurrent changes.
// Without a visit ID, legacy name ownership must identify exactly one active user.
module.exports = function waiterScope(actor, alias = "kitchen_orders") {
  if (actor.role !== "waiter") return {sql:"", params:[]};
  if (!actor.id || !actor.name) return {sql:" AND 1=0", params:[]};
  const owner = `SELECT t.waiter_id FROM tokens t
    WHERE t.table_number=${alias}.table_number AND ${alias}.entity_type='Table'
      AND t.status='active' AND t.created_at<=${alias}.created_at
    ORDER BY t.created_at DESC,t.id DESC LIMIT 1`;
  return {
    sql:` AND LOWER(TRIM(${alias}.waiter_name))=LOWER(?)
      AND COALESCE((${owner}), (SELECT IF(COUNT(*)=1,MIN(u.id),NULL)
        FROM users u WHERE u.status='active' AND LOWER(TRIM(u.name))=LOWER(?)))=?`,
    params:[actor.name,actor.name,actor.id]
  };
};
