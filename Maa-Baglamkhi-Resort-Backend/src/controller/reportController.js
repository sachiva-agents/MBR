const completedPayments = require("../utils/completedPayments");
const db = require("../config/db");

const ensureSchema = async () => {
  await db.query(`
    CREATE TABLE IF NOT EXISTS reports (
      id INT AUTO_INCREMENT PRIMARY KEY,
      type VARCHAR(60) NOT NULL,
      title VARCHAR(255) DEFAULT NULL,
      data JSON DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
};

// DAYWISE
exports.daywise = async (req, res) => {
  const { start, end } = req.query;

  try {
    await ensureSchema();
    const [rows] = await db.query(
      `SELECT DATE(created_at) AS date,
              SUM(CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END) AS total
         FROM ${completedPayments} p
        WHERE status = 'completed' AND created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)
        GROUP BY DATE(created_at) ORDER BY date`,
      [start, end],
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json(err);
  }
};

// ITEM CONSUMPTION
exports.itemConsumption = async (req, res) => {
  try {
    await ensureSchema();
    const [rows] = await db.query(
      `SELECT name AS item_name, SUM(quantity) AS quantity
       FROM order_items
       GROUP BY name`,
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json(err);
  }
};
