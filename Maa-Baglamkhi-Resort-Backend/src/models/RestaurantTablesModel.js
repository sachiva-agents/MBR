const { pool, getConnection } = require('../utils/poolPromise')

class RestaurantTables {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(require("../utils/tableDefinition")("restaurant_tables"))

      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for restaurant_tables:', err.message)
    } finally {
      conn.release()
    }
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`restaurant_tables\` ORDER BY \`sort_order\`, \`number\`", args)
    return rows
  }

  async findByStatus(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`restaurant_tables\` WHERE \`status\` = ?", args)
    return rows
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`restaurant_tables\` WHERE \`id\` = ?", args)
    return rows
  }
}

module.exports = new (RestaurantTables)()
