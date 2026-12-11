
const pool = require('../config/db');

// 处理超过签到宽限期仍未签到的预约
async function processNoShowReservations() {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // 查找预约开始超过15分钟、仍未签到的预约
    const [reservations] = await connection.query(
      `SELECT id, user_id, start_time
       FROM reservations
       WHERE status = 'confirmed'
         AND start_time <= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
       FOR UPDATE`
    );

    let processedCount = 0;

    for (const reservation of reservations) {
      // 再次确认状态，避免重复处理
      const [result] = await connection.query(
        `UPDATE reservations
         SET status = 'no_show'
         WHERE id = ?
           AND status = 'confirmed'`,
        [reservation.id]
      );

      // 只有成功更新的预约才累计爽约
      if (result.affectedRows === 0) {
        continue;
      }

      // 查询该用户最近7天的爽约次数
      const [countRows] = await connection.query(
        `SELECT COUNT(*) AS total
         FROM reservations r
         WHERE r.user_id = ?
           AND r.status = 'no_show'
           AND r.start_time >= DATE_SUB(NOW(), INTERVAL 7 DAY)
           AND r.start_time <= NOW()
           AND NOT EXISTS (
             SELECT 1
             FROM appeals a
             WHERE a.reservation_id = r.id
               AND a.appeal_type = 'no_show_appeal'
               AND a.status = 'approved'
           )`,
        [reservation.user_id]
      );

      const noShowCount = Number(countRows[0].total);

      // 更新累计爽约次数，并按规则扣信用分（每次爽约 -5，最低 0）
      if (noShowCount >= 2) {
        await connection.query(
          `UPDATE users
           SET no_show_count = no_show_count + 1,
               credit_score = GREATEST(credit_score - 5, 0),
               suspended_until = CASE
                 WHEN suspended_until IS NULL
                      OR suspended_until <= NOW()
                 THEN DATE_ADD(NOW(), INTERVAL 7 DAY)
                 ELSE suspended_until
               END
           WHERE id = ?`,
          [reservation.user_id]
        );
      } else {
        await connection.query(
          `UPDATE users
           SET no_show_count = no_show_count + 1,
               credit_score = GREATEST(credit_score - 5, 0)
           WHERE id = ?`,
          [reservation.user_id]
        );
      }

      processedCount++;
    }

    await connection.commit();

    console.log(
      `[爽约处理] 本次处理 ${processedCount} 条预约`
    );

    return processedCount;

  } catch (error) {
    await connection.rollback();
    console.error('[爽约处理失败]', error.message);
    throw error;

  } finally {
    connection.release();
  }
}

module.exports = {
  processNoShowReservations
};
