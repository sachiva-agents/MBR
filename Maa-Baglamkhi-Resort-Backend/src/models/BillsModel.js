const { pool, getConnection } = require('../utils/poolPromise')

class Bills {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(require("../utils/tableDefinition")("bills"))

      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for bills:', err.message)
    } finally {
      conn.release()
    }
  }

  async findByStatus(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`bills\` WHERE \`payment_status\` = ? ORDER BY \`created_at\` DESC", args)
    return rows
  }

  async findByDateRange(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`bills\` WHERE \`created_at\` BETWEEN ? AND ?", args)
    return rows
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`bills\` WHERE \`id\` = ?", args)
    return rows
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`bills\` ORDER BY \`created_at\` DESC", args)
    return rows
  }
}

module.exports = new (Bills)()
