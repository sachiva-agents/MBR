const pool = require("../config/db");

// Buffer the controller response so a failed commit cannot report success.
// Keep external work (printing, notifications) outside the transaction.
module.exports = function atomicWrite(handler, {lockBooking = false} = {}) {
  return async (req, res) => {
    let conn, body, status = 200;
    const tasks = [];
    const reply = {
      status(code) { status = code; return this; },
      json(data) { body = data; },
    };
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const query = async (sql,args=[]) => (await conn.query(sql,args))[0];
      let booking;
      if (lockBooking) {
        [booking] = await query("SELECT * FROM bookings WHERE id=? FOR UPDATE",[req.params.id]);
        if (!booking) reply.status(404).json({message:"Booking not found"});
      }
      if (!body) await handler(req,reply,{conn,query,booking,afterCommit:fn=>tasks.push(fn)});
      if (body === undefined) throw Error("Missing transaction response");
      if (status >= 400) await conn.rollback();
      else await conn.commit();
    } catch (err) {
      if (conn) await conn.rollback().catch(console.error);
      console.error("Transaction failed",err.code || err.message);
      return res.status(500).json({message:"Could not save changes"});
    } finally { conn?.release(); }
    if (status < 400) for (const task of tasks) setImmediate(task);
    return status===200 ? res.json(body) : res.status(status).json(body);
  };
};
