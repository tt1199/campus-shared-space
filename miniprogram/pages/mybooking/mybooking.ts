import { API_BASE, TEST_USER_ID } from '../../utils/config'

// 后端现在返回的是 "YYYY-MM-DD HH:mm:ss" 这种本地时间字符串（不再带 T 和 Z）。
// 所以这里直接按字符串切分，完全不做时区换算，最稳。
// 如果拿到的是带 Z / +08:00 的旧格式 ISO 字符串，才走 new Date 转本地时间兜底。
function formatDateTime(timeStr: string): { date: string; time: string } {
  if (!timeStr) {
    return { date: '-', time: '-' }
  }

  const raw = String(timeStr)
  const isUtc = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw)

  if (!isUtc) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(raw)
    if (m) {
      const pad2 = (v: string) => v.padStart(2, '0')
      return {
        date: `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`,
        time: `${pad2(m[4])}:${pad2(m[5])}`
      }
    }
  }

  // 兜底：旧接口的 UTC 字符串，转成本地时间显示
  const d = new Date(raw)
  if (isNaN(d.getTime())) {
    return { date: '未知日期', time: '未知时间' }
  }

  const p2 = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`,
    time: `${p2(d.getHours())}:${p2(d.getMinutes())}`
  }
}

// 状态映射：把数据库的英文状态转成页面上的中文
function toDisplayStatus(status: string): string {
  if (status === 'confirmed' || status === 'pending') return '待使用'
  if (status === 'checked_in' || status === 'completed') return '已完成'
  if (status === 'cancelled' || status === 'expired' || status === 'no_show') return '已取消'
  return '未知状态'
}

Page({
  data: {
    tabs: ['全部', '待使用', '已完成', '已取消'],
    currentTab: 0,
    bookings: [] as any[],
    filteredBookings: [] as any[]
  },

  onShow() {
    this.loadBookings()
  },

  loadBookings() {
    wx.showLoading({ title: '加载中...' })

    wx.request({
      url: `${API_BASE}/api/reservations/user/${TEST_USER_ID}`,
      method: 'GET',
      success: (res: any) => {
        wx.hideLoading()

        if (res.statusCode !== 200 || !res.data || res.data.code !== 200) {
          wx.showToast({
            title: (res.data && res.data.message) || '获取预约列表失败',
            icon: 'none'
          })
          return
        }

        const rawData: any[] = res.data.data || []
        const now = Date.now()

        const formatted = rawData.map((item: any) => {
          const displayStatus = toDisplayStatus(item.status)
          const start = formatDateTime(item.start_time)
          const end = formatDateTime(item.end_time)

          // 与后端保持一致：已经开始或已取消的预约不能再取消
          const startTs = new Date(String(item.start_time || '').replace(' ', 'T')).getTime()
          const canCancel = displayStatus === '待使用' && !isNaN(startTs) && startTs > now

          return {
            id: item.id,
            reservationNo: item.reservation_no || String(item.id),
            venueName: item.venue_name || '未知场地',
            location: item.venue_location || '-',
            people: (item.people === null || item.people === undefined) ? '-' : item.people,
            status: displayStatus,
            rawStatus: item.status,
            date: start.date,
            startTime: start.time,
            endTime: end.time,
            canCancel
          }
        })

        this.setData({ bookings: formatted })
        this.filterBookings()
      },
      fail: () => {
        wx.hideLoading()
        wx.showToast({ title: '网络请求失败，请检查后端是否已启动', icon: 'none' })
      }
    })
  },

  changeTab(e: any) {
    this.setData({ currentTab: Number(e.currentTarget.dataset.index) })
    this.filterBookings()
  },

  filterBookings() {
    const list: any[] = this.data.bookings || []
    const statusMap = ['全部', '待使用', '已完成', '已取消']
    const status = statusMap[Number(this.data.currentTab)] || '全部'

    const result = status === '全部'
      ? list
      : list.filter((item: any) => item.status === status)

    this.setData({ filteredBookings: result })
  },

  cancelBooking(e: any) {
    const id = e.currentTarget.dataset.id

    wx.showModal({
      title: '取消预约',
      content: '确定要取消这条预约记录吗？',
      success: (res) => {
        if (!res.confirm) return

        wx.showLoading({ title: '取消中...', mask: true })

        wx.request({
          // 后端同时兼容 ?userId= 查询参数和请求体两种写法
          url: `${API_BASE}/api/reservations/${id}?userId=${TEST_USER_ID}`,
          method: 'DELETE',
          success: (apiRes: any) => {
            wx.hideLoading()

            if (apiRes.statusCode === 200 || apiRes.statusCode === 204) {
              wx.showToast({ title: '取消成功', icon: 'success' })
              this.loadBookings()
            } else {
              const msg = (apiRes.data && apiRes.data.message) || '后端拒绝了这次取消'
              wx.showModal({ title: '取消失败', content: msg, showCancel: false })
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

  goCheckin(e: any) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: `/pages/checkin/checkin?id=${id}` })
  },
  goHome() { wx.reLaunch({ url: '/pages/index/index' }) },
  goAppeal() { wx.navigateTo({ url: '/pages/appeal/appeal' }) },
  goCredit() { wx.navigateTo({ url: '/pages/credit/credit' }) }
})
