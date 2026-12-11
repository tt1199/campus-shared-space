import { API_BASE, TEST_USER_ID } from '../../utils/config'

// 后端返回 "YYYY-MM-DD HH:mm:ss" 本地时间字符串，直接按字符串切分，不做时区换算
function splitDateTime(timeStr: string): { date: string; time: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(timeStr || ''))
  if (!m) {
    return { date: '-', time: '-' }
  }
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` }
}

const STATUS_TEXT: Record<string, string> = {
  pending: '待使用',
  confirmed: '待使用',
  checked_in: '已签到',
  completed: '已完成',
  cancelled: '已取消',
  expired: '已失效',
  no_show: '已爽约'
}

Page({
  data: {
    bookingId: '',
    booking: {
      id: '',
      venueName: '',
      date: '',
      startTime: '',
      endTime: '',
      status: ''
    },
    checkedIn: false,
    checkinTime: ''
  },

  onLoad(options: any) {
    const id = options.id || ''

    if (!id) {
      wx.showToast({ title: '缺少预约ID', icon: 'none' })
      return
    }

    this.setData({ bookingId: String(id) })
    this.loadDetail()
  },

  // 从后端读取这条预约的真实信息，不再依赖本地缓存
  loadDetail() {
    wx.showLoading({ title: '加载中...' })

    wx.request({
      url: `${API_BASE}/api/reservations/${this.data.bookingId}?userId=${TEST_USER_ID}`,
      method: 'GET',
      success: (res: any) => {
        if (res.statusCode !== 200 || !res.data || res.data.code !== 200) {
          wx.hideLoading()
          wx.showModal({
            title: '加载失败',
            content: (res.data && res.data.message) || '无法获取预约信息',
            showCancel: false
          })
          return
        }

        const item = res.data.data
        const start = splitDateTime(item.start_time)
        const end = splitDateTime(item.end_time)

        this.setData({
          booking: {
            id: item.reservation_no || String(item.id),
            venueName: item.venue_name || '未知场地',
            date: start.date,
            startTime: start.time,
            endTime: end.time,
            status: STATUS_TEXT[item.status] || item.status
          },
          checkedIn: item.status === 'checked_in' || item.status === 'completed'
        })

        this.loadCheckinRecord()
      },
      fail: () => {
        wx.hideLoading()
        wx.showToast({ title: '网络请求失败，请检查后端是否已启动', icon: 'none' })
      }
    })
  },

  // 查询签到记录，用来显示真实签到时间
  loadCheckinRecord() {
    wx.request({
      url: `${API_BASE}/api/checkins/${this.data.bookingId}`,
      method: 'GET',
      success: (res: any) => {
        wx.hideLoading()

        if (res.statusCode === 200 && res.data && res.data.code === 200) {
          const records = res.data.data || []

          if (records.length > 0) {
            this.setData({
              checkedIn: true,
              checkinTime: `${records[0].check_in_time}`
            })
          }
        }
      },
      fail: () => {
        wx.hideLoading()
      }
    })
  },

  scanCheckin() {
    if (this.data.checkedIn) {
      return
    }

    wx.showModal({
      title: '模拟扫码签到',
      content: '确认完成本次场地签到吗？',
      success: (res) => {
        if (!res.confirm) return

        wx.showLoading({ title: '签到中...', mask: true })

        wx.request({
          url: `${API_BASE}/api/checkins/${this.data.bookingId}`,
          method: 'POST',
          header: { 'content-type': 'application/json' },
          data: {
            userId: TEST_USER_ID,
            method: 'manual'
          },
          success: (apiRes: any) => {
            wx.hideLoading()

            if (apiRes.statusCode === 200) {
              const data = apiRes.data && apiRes.data.data

              wx.showToast({ title: '签到成功', icon: 'success' })
              this.setData({
                checkedIn: true,
                checkinTime: (data && data.checkInTime) || ''
              })
              this.loadDetail()
            } else {
              // 未到签到时间 / 已签到 / 状态不允许等，都由后端判定
              wx.showModal({
                title: '签到失败',
                content: (apiRes.data && apiRes.data.message) || '后端拒绝了这次签到',
                showCancel: false
              })
            }
          },
          fail: () => {
            wx.hideLoading()
            wx.showToast({ title: '网络请求失败', icon: 'none' })
          }
        })
      }
    })
  },

  goMyBooking() {
    wx.redirectTo({ url: '/pages/mybooking/mybooking' })
  }
})
