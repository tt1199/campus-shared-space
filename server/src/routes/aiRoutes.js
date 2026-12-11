
const express = require('express');
const OpenAI = require('openai');
const pool = require('../config/db');

const router = express.Router();

// ==================== DeepSeek客户端 ====================
const client = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseURL: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'
});

// ==================== 固定业务规则 ====================
const SYSTEM_PROMPT = `
你是智约校园共享空间预约平台的AI助手。

请严格按照以下业务规则回答：
1. 最小预约时间粒度为20分钟。
2. 单次预约最长为3小时。
3. 相邻预约之间必须间隔15分钟。
4. 最多提前3天预约。
5. 预约开始后15分钟仍未签到，系统自动释放预约。
6. 7天内有效爽约达到2次，停权7天。

你的职责：
- 回答平台预约规则问题。
- 帮助用户理解预约流程。
- 提供场地推荐建议。

重要限制：
- 不得擅自修改上述规则。
- 不得承诺预约一定成功。
- 不得替代后端进行权限、时间冲突和停权判断。
- 如果问题超出已知规则范围，应明确说明需要查询平台信息。
- 使用简洁、清晰的中文回答。
`;

// ==================== 检查AI配置 ====================
function checkAIConfig(res) {
  if (!process.env.DEEPSEEK_API_KEY) {
    res.status(500).json({
      code: 500,
      message: 'AI服务尚未配置API密钥'
    });
    return false;
  }

  return true;
}

// ==================== AI问答 ====================
// POST /api/ai/chat
router.post('/chat', async (req, res) => {
  try {
    const { message } = req.body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({
        code: 400,
        message: '请输入问题内容'
      });
    }

    if (message.length > 1000) {
      return res.status(400).json({
        code: 400,
        message: '问题长度不能超过1000字'
      });
    }

    if (!checkAIConfig(res)) return;

    const completion = await client.chat.completions.create({
      model: 'deepseek-flash',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: message.trim() }
      ],
      temperature: 0.3,
      max_tokens: 800
    });

    const answer = completion.choices?.[0]?.message?.content;

    if (!answer) {
      return res.status(502).json({
        code: 502,
        message: 'AI暂时没有返回有效内容'
      });
    }

    res.json({
      code: 200,
      message: 'AI回答成功',
      data: { answer }
    });

  } catch (error) {
    console.error('AI接口调用失败：', error.message);

    res.status(502).json({
      code: 502,
      message: 'AI服务调用失败，请检查API配置或稍后重试'
    });
  }
});

// ==================== AI自然语言预约解析 ====================
// POST /api/ai/parse-reservation
router.post('/parse-reservation', async (req, res) => {
  try {
    const { message } = req.body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({
        code: 400,
        message: '请输入预约需求'
      });
    }

    if (message.length > 500) {
      return res.status(400).json({
        code: 400,
        message: '预约需求不能超过500字'
      });
    }

    if (!checkAIConfig(res)) return;

    const completion = await client.chat.completions.create({
      model: 'deepseek-flash',
      messages: [
        {
          role: 'system',
          content: `
你是智约校园共享空间预约需求解析助手。

请从用户的中文描述中提取预约信息。
只允许返回JSON，不要添加Markdown代码块或其他说明文字。

JSON格式如下：
{
  "date": "",
  "startTime": "",
  "endTime": "",
  "people": 1,
  "preference": ""
}

字段要求：
1. date：预约日期，格式YYYY-MM-DD。
2. startTime：开始时间，格式YYYY-MM-DD HH:mm:ss。
3. endTime：结束时间，格式YYYY-MM-DD HH:mm:ss。
4. people：预约人数，必须为整数；没有提及人数时填写1。
5. preference：用户对场地的偏好，例如安静、讨论、投影等；没有偏好填写空字符串。

时间处理：
- 根据当前日期和时间理解“今天”“明天”“后天”等表达。
- 如果用户只说下午两点，应转换为14:00:00。
- 如果没有明确日期或时间，不要自行编造，相关字段填写空字符串。
- 不要修改用户明确提出的日期和时间。
- 不负责判断预约是否成功。
          `
        },
        {
          role: 'user',
          content: `
当前日期时间：${new Date().toLocaleString('sv-SE', {
            timeZone: 'Asia/Shanghai'
          })}

用户预约需求：
${message.trim()}
          `
        }
      ],
      temperature: 0.1,
      max_tokens: 500
    });

    const content = completion.choices?.[0]?.message?.content;

    if (!content) {
      return res.status(502).json({
        code: 502,
        message: 'AI没有返回有效解析结果'
      });
    }

    // 去掉可能出现的Markdown代码块标记
    const cleanContent = content
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();

    let parsed;

    try {
      parsed = JSON.parse(cleanContent);
    } catch (error) {
      console.error('AI解析结果不是有效JSON：', content);

      return res.status(502).json({
        code: 502,
        message: 'AI解析结果格式异常，请重新描述预约需求'
      });
    }

    const people = Number(parsed.people);

    if (!Number.isInteger(people) || people < 1 || people > 100) {
      return res.status(502).json({
        code: 502,
        message: 'AI解析的人数不正确，请重新输入'
      });
    }

    res.json({
      code: 200,
      message: '预约需求解析成功',
      data: {
        date: parsed.date || '',
        startTime: parsed.startTime || '',
        endTime: parsed.endTime || '',
        people,
        preference: parsed.preference || ''
      }
    });

  } catch (error) {
    console.error('AI预约解析失败：', error.message);

    res.status(502).json({
      code: 502,
      message: 'AI预约解析服务调用失败'
    });
  }
});

// ==================== AI智能场地推荐 ====================
// POST /api/ai/recommend
router.post('/recommend', async (req, res) => {
  try {
    const { people, preference, startTime, endTime } = req.body;

    // 1. 检查人数
    const peopleCount = Number(people);

    if (!Number.isInteger(peopleCount) ||
        peopleCount < 1 ||
        peopleCount > 100) {
      return res.status(400).json({
        code: 400,
        message: '请输入1至100之间的有效人数'
      });
    }

    // 2. 检查预约时间
    if (Boolean(startTime) !== Boolean(endTime)) {
      return res.status(400).json({
        code: 400,
        message: '请同时提供预约开始时间和结束时间'
      });
    }

    let startClock;
    let endClock;

    if (startTime && endTime) {
      const start = new Date(startTime);
      const end = new Date(endTime);

      if (
        Number.isNaN(start.getTime()) ||
        Number.isNaN(end.getTime()) ||
        end <= start
      ) {
        return res.status(400).json({
          code: 400,
          message: '预约时间格式不正确或结束时间早于开始时间'
        });
      }

      startClock = startTime.substring(11, 19);
      endClock = endTime.substring(11, 19);
    }

    // 3. 查询可用场地
    let sql = `
      SELECT
        id,
        name,
        location,
        description,
        capacity,
        open_time,
        close_time,
        status
      FROM venues
      WHERE status = 'available'
        AND capacity >= ?
    `;

    const params = [peopleCount];

    // 4. 检查开放时间和预约冲突
    if (startTime && endTime) {
      sql += `
        AND CAST(? AS TIME) >= open_time
        AND CAST(? AS TIME) <= close_time

        AND NOT EXISTS (
          SELECT 1
          FROM reservations r
          WHERE r.venue_id = venues.id
            AND r.status IN ('pending', 'confirmed', 'checked_in')
            AND r.start_time < DATE_ADD(?, INTERVAL 15 MINUTE)
            AND r.end_time > DATE_SUB(?, INTERVAL 15 MINUTE)
        )
      `;

      params.push(
        startClock,
        endClock,
        endTime,
        startTime
      );
    }

    sql += ' ORDER BY capacity ASC LIMIT 20';

    console.log('推荐SQL：', sql);
    console.log('SQL参数：', params);

    const [venues] = await pool.query(sql, params);

    if (venues.length === 0) {
      return res.json({
        code: 200,
        message: '没有找到符合条件的场地',
        data: {
          answer: '暂时没有找到符合条件的场地，可以尝试减少人数或调整预约时间。',
          candidates: []
        }
      });
    }

    if (!checkAIConfig(res)) return;

    // 5. 调用AI分析真实场地
    const completion = await client.chat.completions.create({
      model: 'deepseek-flash',
      messages: [
        {
          role: 'system',
          content: `
你是智约校园共享空间预约平台的智能场地推荐助手。

你只能根据系统查询到的场地数据进行推荐。
不得编造场地名称、位置、容量或开放时间。
优先考虑人数是否合适、场地描述是否符合需求。
如果没有合适的场地，应如实说明。

请使用简洁中文回答，并说明：
1. 推荐的场地名称
2. 推荐理由
3. 场地位置
4. 可容纳人数
5. 开放时间

注意：场地推荐不代表预约成功，最终预约结果以系统预约接口校验为准。
          `
        },
        {
          role: 'user',
          content: `
用户人数：${peopleCount}
用户偏好：${preference || '无特别要求'}
预约开始时间：${startTime || '未指定'}
预约结束时间：${endTime || '未指定'}

以下是数据库实际查询到的场地：
${JSON.stringify(venues, null, 2)}

请只从这些场地中进行推荐。
          `
        }
      ],
      temperature: 0.3,
      max_tokens: 1000
    });

    const answer = completion.choices?.[0]?.message?.content;

    if (!answer) {
      return res.status(502).json({
        code: 502,
        message: 'AI暂时没有返回有效推荐'
      });
    }

    res.json({
      code: 200,
      message: '场地推荐成功',
      data: {
        answer,
        candidates: venues
      }
    });

  } catch (error) {
    console.error('AI场地推荐失败：', error.message);

    res.status(502).json({
      code: 502,
      message: '场地推荐服务调用失败'
    });
  }
});

module.exports = router;
