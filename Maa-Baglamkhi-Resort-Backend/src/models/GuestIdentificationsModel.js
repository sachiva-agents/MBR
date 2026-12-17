const { pool, getConnection } = require('../utils/poolPromise')

class GuestIdentifications {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(`CREATE TABLE IF NOT EXISTS \`guest_identifications\` (
            \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`booking_id\` BIGINT UNSIGNED,
  \`guest_profile_id\` BIGINT UNSIGNED,
  \`id_type\` ENUM(\'aadhaar\',\'passport\',\'driving_license\',\'voter_id\',\'other\') NOT NULL,
  \`id_number\` VARCHAR(100) NOT NULL,
  \`file_url\` VARCHAR(500),
  \`verified\` TINYINT(1) DEFAULT 0,
  \`verified_by\` BIGINT UNSIGNED,
  \`verified_at\` DATETIME,
  \`created_at\` TIMESTAMP,
  PRIMARY KEY (\`id\`),
  KEY \`idx_booking\` (\`booking_id\`),
  KEY \`idx_guest\` (\`guest_profile_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)

      const [columns] = await conn.query("SHOW COLUMNS FROM guest_identifications")
      const present = new Set(columns.map(c => c.Field))
      for (const [name, type] of Object.entries({
        document_type: "VARCHAR(32)", notes: "TEXT", uploaded_by: "VARCHAR(191)",
        is_accepted: "TINYINT(1) DEFAULT 0"
      })) {
        if (!present.has(name)) {
          try { await conn.query("ALTER TABLE guest_identifications ADD COLUMN " + name + " " + type) }
          catch (err) { if (err.code !== "ER_DUP_FIELDNAME") throw err }
        }
      }
      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for guest_identifications:', err.message)
    } finally {
      conn.release()
    }
  }

  async findByBookingId(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`guest_identifications\` WHERE \`booking_id\` = ?", args)
    return rows
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`guest_identifications\` WHERE \`id\` = ?", args)
    return rows
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`guest_identifications\` ORDER BY \`created_at\` DESC", args)
    return rows
  }
}

module.exports = new (GuestIdentifications)()
