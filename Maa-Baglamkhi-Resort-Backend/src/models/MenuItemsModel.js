const { pool, getConnection } = require('../utils/poolPromise')

class MenuItems {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(require("../utils/tableDefinition")("menu_items"))

      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for menu_items:', err.message)
    } finally {
      conn.release()
    }
  }

  async findAllAvailable(...args) {
    const [rows] = await this.pool.execute("SELECT mi.*, mc.name as category_name FROM \`menu_items\` mi JOIN \`menu_categories\` mc ON mi.category_id = mc.id WHERE mi.status = \'available\' ORDER BY mc.sort_order, mi.sort_order", args)
    return rows
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`menu_items\` WHERE \`id\` = ?", args)
    return rows
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`menu_items\` ORDER BY \`created_at\` DESC", args)
    return rows
  }
}

module.exports = new (MenuItems)()
