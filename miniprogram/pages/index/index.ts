
import { API_BASE } from '../../utils/config'

console.log('智约小程序控制台测试成功');

Page({
  data: {
    today: '',
    maxDate: '',
    date: '',

    types: ['全部类型', '自习室', '讨论室', '会议室'],
    typeIndex: 0,

    venues: [
      {
        id: 1,
        name: '场地A · 讨论室',
        location: '图书馆2层',
        capacity: 6,
        type: '讨论室',
        status: '可预约',
        time: '14:00—15:00'
      },
      {
        id: 2,
        name: '场地B · 自习室',
        location: '教学楼A区',
        capacity: 4,
        type: '自习室',
        status: '可预约',
        time: '09:00—11:00'
      },
      {
        id: 3,
        name: '场地C · 会议室',
        location: '教学楼B区',
        capacity: 8,
        type: '会议室',
        status: '可预约',
        time: '15:20—17:00'
      }
    ],

    // AI预约
    aiInput: '',
    aiLoading: false,
    aiParsed: null as any,
    aiCandidates: [] as any[],
    aiAnswer: '',
    aiError: ''
  },

  onLoad() {
    const now = new Date()
    const today = this.formatDate(now)

    const max = new Date(now)
    max.setDate(max.getDate() + 3)

    this.setData({
      today,
      maxDate: this.formatDate(max),
      date: today
    })
  },

  formatDate(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  },

  onDateChange(e: any) {
    this.setData({
      date: e.detail.value
    })
  },

  onTypeChange(e: any) {
    this.setData({
      typeIndex: Number(e.detail.value)
    })
  },

  // 普通场地筛选
  searchVenue() {
    const selectedType = this.data.types[this.data.typeIndex]

    const allVenues = [
      {
        id: 1,
        name: '场地A · 讨论室',
        location: '图书馆2层',
        capacity: 6,
        type: '讨论室',
        status: '可预约',
        time: '14:00—15:00'
      },
      {
        id: 2,
        name: '场地B · 自习室',
        location: '教学楼A区',
        capacity: 4,
        type: '自习室',
        status: '可预约',
        time: '09:00—11:00'
      },
      {
        id: 3,
        name: '场地C · 会议室',
        location: '教学楼B区',
        capacity: 8,
        type: '会议室',
        status: '可预约',
        time: '15:20—17:00'
      }
    ]

    const result = selectedType === '全部类型'
      ? allVenues
      : allVenues.filter(item => item.type === selectedType)

    this.setData({
      venues: result
    })

    wx.showToast({
      title: '查询完成',
      icon: 'success'
    })
  },

  // AI输入
  onAiInput(e: any) {
    this.setData({
      aiInput: e.detail.value
    })
  },

  // AI智能预约
  async startAiBooking() {
    const message = this.data.aiInput.trim()

    if (!message) {
      wx.showToast({
        title: '请描述预约需求',
        icon: 'none'
      })
      return
    }

    if (this.data.aiLoading) return

    this.setData({
      aiLoading: true,
      aiError: '',
      aiParsed: null,
      aiCandidates: [],
      aiAnswer: ''
    })

    try {
      // 1. AI解析预约信息
      const parseResult: any = await this.requestApi(
        '/api/ai/parse-reservation',
        { message }
      )

      if (parseResult.code !== 200) {
        throw new Error(parseResult.message || '预约信息解析失败')
      }

      const parsed = parseResult.data

      this.setData({
        aiParsed: parsed
      })

      // 检查必填信息
      if (
        !parsed.date ||
        !parsed.startTime ||
        !parsed.endTime ||
        !parsed.people
      ) {
        this.setData({
          aiError: '预约信息不完整，请补充日期、时间或人数后重新描述。'
        })
        return
      }

            // 2. 组合日期和时间（兼容 AI 返回纯时间或完整时间）
      // 如果包含横杠 "-"，说明 AI 已经返回了完整的日期（如 "2026-12-12 14:00:00"），直接使用
      // 如果没有，说明只返回了时间（如 "14:00"），需要手动拼接日期
      let startDateTime = parsed.startTime.includes('-') 
        ? parsed.startTime.replace(' ', 'T') 
        : `${parsed.date}T${parsed.startTime}:00`;
        
      let endDateTime = parsed.endTime.includes('-') 
        ? parsed.endTime.replace(' ', 'T') 
        : `${parsed.date}T${parsed.endTime}:00`;

      // 打印传给场地推荐接口的时间
      console.log('传给场地推荐的开始时间：', startDateTime);
      console.log('传给场地推荐的结束时间：', endDateTime);

      // 3. AI推荐场地
      const recommendResult: any = await this.requestApi(
        '/api/ai/recommend',
        {
          people: Number(parsed.people),
          preference: parsed.preference || '',
          startTime: startDateTime,
          endTime: endDateTime
        }
      )

      if (recommendResult.code !== 200) {
        throw new Error(recommendResult.message || '场地推荐失败')
      }

      const candidates = recommendResult.data.candidates || []

      this.setData({
        aiCandidates: candidates,
        aiAnswer: recommendResult.data.answer || '',
        aiError: candidates.length === 0
          ? '暂时没有符合条件的场地，请调整预约时间或人数。'
          : ''
      })

      wx.showToast({
        title: candidates.length > 0 ? '推荐完成' : '暂无合适场地',
        icon: candidates.length > 0 ? 'success' : 'none'
      })

    } catch (error: any) {
      console.error('AI预约失败：', error)

      this.setData({
        aiError: error.message || 'AI服务暂时不可用'
      })

      wx.showToast({
        title: 'AI请求失败',
        icon: 'none'
      })

    } finally {
      this.setData({
        aiLoading: false
      })
    }
  },

  // 选择AI推荐场地
  chooseAiVenue(e: any) {
    const index = Number(e.currentTarget.dataset.index)
    const venue = this.data.aiCandidates[index]
    const parsed = this.data.aiParsed

    if (!venue || !parsed) return

        // 处理纯时间：如果带有日期，只截取时间部分 (例如把 "2026-12-12 14:00:00" 变成 "14:00")
        const pureStartTime = parsed.startTime.includes(' ') 
        ? parsed.startTime.split(' ')[1].substring(0, 5) 
        : parsed.startTime.substring(0, 5);
        
      const pureEndTime = parsed.endTime.includes(' ') 
        ? parsed.endTime.split(' ')[1].substring(0, 5) 
        : parsed.endTime.substring(0, 5);
  
      const url =
        `/pages/booking/booking` +
        `?id=${venue.id}` +
        `&name=${encodeURIComponent(venue.name)}` +
        `&location=${encodeURIComponent(venue.location || '')}` +
        `&capacity=${venue.capacity}` +
        `&date=${parsed.date}` +
        `&startTime=${pureStartTime}` +
        `&endTime=${pureEndTime}` +
        `&people=${parsed.people}` +
        `&preference=${encodeURIComponent(parsed.preference || '')}`

    wx.navigateTo({
      url,
      fail: (error) => {
        console.error('打开预约页面失败：', error)
        wx.showToast({
          title: '无法打开预约页面',
          icon: 'none'
        })
      }
    })
  },

  // 请求后端
  requestApi(path: string, data: any): Promise<any> {
    return new Promise((resolve, reject) => {
      wx.request({
        url: API_BASE + path,
        method: 'POST',
        data,
        header: {
          'content-type': 'application/json'
        },
        success: (res) => {
          console.log('请求接口：', path)
          console.log('服务器状态码：', res.statusCode)
          console.log('服务器返回：', res.data)
        
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(res.data)
          } else {
            reject(new Error(`接口：${path}，状态码：${res.statusCode}，原因：${typeof res.data === 'object' && res.data !== null && !ArrayBuffer.isView(res.data) && 'message' in res.data
  ? String(res.data.message || '接口不存在')
  : '接口不存在'}`));
          }
        },
        fail: (error) => {
          reject(new Error(error.errMsg || '无法连接后端服务'))
        }
      })
    })
  },

  // 普通预约入口
  goBooking(e: any) {
    const id = e.currentTarget.dataset.id

    wx.navigateTo({
      url: `/pages/booking/booking?id=${id}`,
      fail: () => {
        wx.showToast({
          title: '预约页面打开失败',
          icon: 'none'
        })
      }
    })
  },

  goMyBooking() {
    wx.navigateTo({
      url: '/pages/mybooking/mybooking'
    })
  },

  goAppeal() {
    wx.navigateTo({
      url: '/pages/appeal/appeal'
    })
  },

  goCredit() {
    wx.navigateTo({
      url: '/pages/credit/credit'
    })
  }
})
