const { pool, getConnection } = require('../utils/poolPromise')

class ResortProfiles {
  constructor() {
    this.pool = pool
  }

  async ensureSchema() {
    const conn = await getConnection()
    try {
      await conn.beginTransaction()

      await conn.query(`CREATE TABLE IF NOT EXISTS \`resort_profiles\` (
            \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`name\` VARCHAR(191) NOT NULL,
  \`tagline\` VARCHAR(255),
  \`description\` TEXT,
  \`address_line1\` VARCHAR(255),
  \`address_line2\` VARCHAR(255),
  \`city\` VARCHAR(100),
  \`state\` VARCHAR(100),
  \`country\` VARCHAR(100) DEFAULT \'India\',
  \`pincode\` VARCHAR(20),
  \`phone\` VARCHAR(30),
  \`email\` VARCHAR(191),
  \`website\` VARCHAR(255),
  \`gstin\` VARCHAR(50),
  \`check_in_time\` TIME DEFAULT \'14:00:00\',
  \`check_out_time\` TIME DEFAULT \'11:00:00\',
  \`logo_url\` VARCHAR(500),
  \`cover_image_url\` VARCHAR(500),
  \`created_at\` TIMESTAMP,
  \`updated_at\` TIMESTAMP,
  PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)

      await conn.commit()
    } catch (err) {
      await conn.rollback()
      console.error('Schema error for resort_profiles:', err.message)
    } finally {
      conn.release()
    }
  }

  async findById(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`resort_profiles\` WHERE \`id\` = ?", args)
    return rows
  }

  async findAll(...args) {
    const [rows] = await this.pool.execute("SELECT * FROM \`resort_profiles\` ORDER BY \`created_at\` DESC", args)
    return rows
  }
  async displayName() {
    const [rows] = await this.pool.query("SELECT name FROM resort_profiles ORDER BY id LIMIT 1")
    return rows[0]?.name?.trim() || ""
  }

  async invoiceProfile() {
    const [rows] = await this.pool.query(`
      SELECT name, address_line1 AS address, address_line2 AS district,
             phone, email, website, gstin, LEFT(gstin, 2) AS stateCode
      FROM resort_profiles ORDER BY id LIMIT 1`)
    return rows[0] || null
  }

  async forPrint() {
    const profile = await this.invoiceProfile()
    if (!profile?.gstin) throw new Error("Configure Resort Details before printing.")
    return profile
  }

  async saveInvoiceProfile(profile) {
    const { name, address, district, phone, email, website, gstin } = profile
    const [rows] = await this.pool.query("SELECT id FROM resort_profiles ORDER BY id LIMIT 1")
    await this.pool.execute(`
      INSERT INTO resort_profiles
        (id, name, address_line1, address_line2, phone, email, website, gstin, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
      ON DUPLICATE KEY UPDATE name=VALUES(name), address_line1=VALUES(address_line1),
        address_line2=VALUES(address_line2), phone=VALUES(phone), email=VALUES(email),
        website=VALUES(website), gstin=VALUES(gstin), updated_at=NOW()`,
      [rows[0]?.id ?? 1, name, address, district, phone, email, website, gstin])
    return this.invoiceProfile()
  }
}

module.exports = new (ResortProfiles)()
