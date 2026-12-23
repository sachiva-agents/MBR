const { pool, getConnection } = require('../utils/poolPromise')

class Payments {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(require("../utils/tableDefinition")("payments"))

      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for payments:', err.message)
    } finally {
      conn.release()
    }
  }

  async findByBookingId(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`payments\` WHERE \`booking_id\` = ? ORDER BY \`created_at\`", args)
    return rows
  }

  async findCompleted(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`payments\` WHERE \`status\` = \'completed\' ORDER BY \`created_at\` DESC", args)
    return rows
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`payments\` WHERE \`id\` = ?", args)
    return rows
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`payments\` ORDER BY \`created_at\` DESC", args)
    return rows
  }
}

module.exports = new (Payments)()
