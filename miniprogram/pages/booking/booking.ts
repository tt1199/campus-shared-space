import { API_BASE, TEST_USER_ID } from '../../utils/config'

Page({
  data: {
    venueId: 1,
    venueName: '场地A · 讨论室',
    location: '图书馆2层',
    capacity: 6,

    today: '',
    maxDate: '',
    date: '',

    startTime: '14:00',
    endTime: '15:00',

    people: '3',
    reason: ''
  },

  onLoad(options: any) {
    // 1. 初始化日期范围
    const now = new Date()
    const max = new Date(now)
    max.setDate(max.getDate() + 3)

    const formatDate = (date: Date) => {
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${year}-${month}-${day}`
    }

    let venueName = ''
    let location = ''
    let capacity = 0

    // 2. 区分是 AI 推荐过来的，还是首页普通点击进来的
    if (options.name && options.capacity) {
      // AI 推荐跳转，直接使用 URL 传过来的参数
      venueName = decodeURIComponent(options.name)
      location = decodeURIComponent(options.location || '')
      capacity = Number(options.capacity)
    } else {
      // 普通点击跳转，使用写死的字典兜底
      const venues: any = {
        '1': { name: '场地A · 讨论室', location: '图书馆2层', capacity: 6 },
        '2': { name: '场地B · 自习室', location: '教学楼A区', capacity: 4 },
        '3': { name: '场地C · 会议室', location: '教学楼B区', capacity: 8 }
      }
      const id = options.id || '1'
      const venue = venues[id] || venues['1']
      venueName = venue.name
      location = venue.location
      capacity = venue.capacity
    }

    // 3. 渲染数据（如果有 URL 参数则优先使用，否则用默认值）
    this.setData({
      venueId: Number(options.id || 1),
      venueName,
      location,
      capacity,
      today: formatDate(now),
      maxDate: formatDate(max),
      date: options.date || formatDate(now),
      startTime: options.startTime || '14:00',
      endTime: options.endTime || '15:00',
      people: options.people || '3'
    })
  },

  onDateChange(e: any) {
    this.setData({ date: e.detail.value })
  },

  onStartChange(e: any) {
    this.setData({ startTime: e.detail.value })
  },

  onEndChange(e: any) {
    this.setData({ endTime: e.detail.value })
  },

  onPeopleChange(e: any) {
    this.setData({ people: e.detail.value })
  },

  onReasonChange(e: any) {
    this.setData({ reason: e.detail.value })
  },

  submitBooking() {
    const { date, startTime, endTime, people, capacity } = this.data

    // === 前端业务校验（保留你原有的规则） ===
    if (!people || Number(people) < 1) {
      wx.showToast({ title: '请输入正确人数', icon: 'none' })
      return
    }

    if (Number(people) > capacity) {
      wx.showToast({ title: '超过场地最大容量', icon: 'none' })
      return
    }

    const start = startTime.split(':').map(Number)
    const end = endTime.split(':').map(Number)
    const startMinutes = start[0] * 60 + start[1]
    const endMinutes = end[0] * 60 + end[1]
    const duration = endMinutes - startMinutes

    if (duration <= 0) {
      wx.showToast({ title: '结束时间必须晚于开始时间', icon: 'none' })
      return
    }

    if (start[1] % 20 !== 0 || end[1] % 20 !== 0) {
      wx.showToast({ title: '时间必须符合20分钟粒度', icon: 'none' })
      return
    }

    if (duration > 180) {
      wx.showToast({ title: '单次预约不能超过3小时', icon: 'none' })
      return
    }

    const now = new Date()
    const selectedDate = new Date(date + 'T00:00:00')
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const lastDate = new Date(today)
    lastDate.setDate(lastDate.getDate() + 3)

    if (selectedDate < today || selectedDate > lastDate) {
      wx.showToast({ title: '只能提前3天预约', icon: 'none' })
      return
    }

    // === 确认弹窗 ===
    wx.showModal({
      title: '预约确认',
      content:
        `场地：${this.data.venueName}\n` +
        `日期：${date}\n` +
        `时间：${startTime}—${endTime}\n` +
        `人数：${people}人\n\n` +
        '确认提交预约吗？',
      success: (res) => {
        if (res.confirm) {
          this.requestSubmitBooking(date, startTime, endTime)
        }
      }
    })
  },

  // === 新增：真正请求后端写入数据库 ===
  requestSubmitBooking(date: string, startTime: string, endTime: string) {
    wx.showLoading({ title: '提交中...', mask: true })

    // 拼接成后端要求的 "YYYY-MM-DD HH:mm:ss" 格式
    const startDateTime = `${date} ${startTime}:00`
    const endDateTime = `${date} ${endTime}:00`

    wx.request({
      url: `${API_BASE}/api/reservations`,
      method: 'POST',
      header: { 'content-type': 'application/json' },
      data: {
        userId: TEST_USER_ID, // 课程项目阶段还没做登录，固定用 1 号测试学生
        venueId: this.data.venueId,
        startTime: startDateTime,
        endTime: endDateTime,
        people: Number(this.data.people),
        reason: this.data.reason || '无'
      },
      success: (apiRes: any) => {
        wx.hideLoading()
        
        if (apiRes.statusCode === 200 || apiRes.statusCode === 201) {
          wx.showToast({ title: '预约成功', icon: 'success' })
          setTimeout(() => {
            wx.redirectTo({ url: '/pages/mybooking/mybooking' })
          }, 1000)
        } else {
          // 后端业务规则拦截报错（比如冲突、时间不对等）
          wx.showModal({
            title: '预约失败',
            content: (apiRes.data && apiRes.data.message) || '请求后端失败',
            showCancel: false
          })
        }
      },
      fail: (error) => {
        wx.hideLoading()
      
        console.error('提交预约请求失败：', error)
      
        wx.showModal({
          title: '网络请求失败',
          content: error.errMsg || '未知网络错误',
          showCancel: false,
          confirmText: '知道了'
        })
      }
    })
  }
})