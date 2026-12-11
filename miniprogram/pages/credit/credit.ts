import { API_BASE, TEST_USER_ID } from '../../utils/config'

// 后端返回 "YYYY-MM-DD HH:mm:ss"，直接切字符串
function splitDateTime(timeStr: string): { date: string; time: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(timeStr || ''))
  if (!m) {
    return { date: '-', time: '-' }
  }
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` }
}

Page({
  data: {
    score: 0,
    level: '',
    noShowCount: 0,
    isSuspended: false,
    suspendedUntil: '',
    records: [] as any[]
  },

  onShow() {
    this.loadCredit()
  },

  // 信用分与扣分记录全部来自后端，不再用写死的 100 分和本地缓存
  loadCredit() {
    wx.request({
      url: `${API_BASE}/api/users/${TEST_USER_ID}`,
      method: 'GET',
      success: (res: any) => {
        if (res.statusCode !== 200 || !res.data || res.data.code !== 200) {
          wx.showToast({
            title: (res.data && res.data.message) || '获取信用信息失败',
            icon: 'none'
          })
          return
        }

        const data = res.data.data
        const records = (data.records || []).map((item: any) => {
          const start = splitDateTime(item.startTime)
          return {
            id: item.id,
            title: `${item.venueName} · ${item.statusText}`,
            time: `${start.date} ${start.time}`,
            value: item.statusText
          }
        })

        this.setData({
          score: data.creditScore,
          level: data.creditLevel,
          noShowCount: data.noShowCount,
          isSuspended: data.isSuspended,
          suspendedUntil: data.suspendedUntil || '',
          records
        })
      },
      fail: () => {
        wx.showToast({ title: '网络请求失败，请检查后端是否已启动', icon: 'none' })
      }
    })
  },

  goHome() {
    wx.reLaunch({ url: '/pages/index/index' })
  },

  goMyBooking() {
    wx.redirectTo({ url: '/pages/mybooking/mybooking' })
  },

  goAppeal() {
    wx.redirectTo({ url: '/pages/appeal/appeal' })
  }
})
