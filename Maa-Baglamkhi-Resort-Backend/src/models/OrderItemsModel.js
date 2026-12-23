const { pool, getConnection } = require('../utils/poolPromise')

class OrderItems {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(require("../utils/tableDefinition")("order_items"))

      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for order_items:', err.message)
    } finally {
      conn.release()
    }
  }

  async findByOrderId(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`order_items\` WHERE \`order_id\` = ? ORDER BY \`id\`", args)
    return rows
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`order_items\` WHERE \`id\` = ?", args)
    return rows
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`order_items\` ORDER BY \`created_at\` DESC", args)
    return rows
  }
}

module.exports = new (OrderItems)()
