const { pool, getConnection } = require('../utils/poolPromise')

class Orders {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(require("../utils/tableDefinition")("orders"))

      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for orders:', err.message)
    } finally {
      conn.release()
    }
  }

  async findActive(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`orders\` WHERE \`status\` NOT IN (\'completed\',\'cancelled\') ORDER BY \`created_at\` DESC", args)
    return rows
  }

  async findByTable(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`orders\` WHERE \`table_number\` = ? AND \`status\` NOT IN (\'completed\',\'cancelled\') ORDER BY \`created_at\` DESC", args)
    return rows
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`orders\` WHERE \`id\` = ?", args)
    return rows
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`orders\` ORDER BY \`created_at\` DESC", args)
    return rows
  }
}

module.exports = new (Orders)()
