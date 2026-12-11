import { API_BASE, TEST_USER_ID } from '../../utils/config'

// 后端返回 "YYYY-MM-DD HH:mm:ss"，直接切字符串，避免时区偏移
function splitDateTime(timeStr: string): { date: string; time: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(timeStr || ''))
  if (!m) {
    return { date: '-', time: '-' }
  }
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` }
}

const APPEAL_TYPE_TEXT: Record<string, string> = {
  cancel: '取消申诉',
  no_show_appeal: '爽约申诉'
}

const APPEAL_STATUS_TEXT: Record<string, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已驳回'
}

// 可申诉的记录（后端只接受这两种）
interface AppealTarget {
  id: number
  appealType: 'cancel' | 'no_show_appeal'
  label: string
}

Page({
  data: {
    pendingBookings: [] as any[],
    appealTargets: [] as AppealTarget[],
    appealTargetLabels: [] as string[],
    targetIndex: 0,
    appealReason: '',
    appealRecords: [] as any[]
  },

  onShow() {
    this.loadBookings()
    this.loadAppeals()
  },

  // 待使用的预约 + 可申诉的记录，都来自后端
  loadBookings() {
    wx.request({
      url: `${API_BASE}/api/reservations/user/${TEST_USER_ID}`,
      method: 'GET',
      success: (res: any) => {
        if (res.statusCode !== 200 || !res.data || res.data.code !== 200) {
          return
        }

        const list: any[] = res.data.data || []
        const now = Date.now()

        const pendingBookings = list
          .filter((item) => item.status === 'confirmed' || item.status === 'pending')
          .map((item) => {
            const start = splitDateTime(item.start_time)
            const end = splitDateTime(item.end_time)
            const startTs = new Date(String(item.start_time).replace(' ', 'T')).getTime()

            return {
              id: item.id,
              venueName: item.venue_name || '未知场地',
              location: item.venue_location || '-',
              date: start.date,
              startTime: start.time,
              endTime: end.time,
              status: '待使用',
              canCancel: !isNaN(startTs) && startTs > now
            }
          })

        const appealTargets: AppealTarget[] = list
          .filter((item) => item.status === 'no_show' || item.status === 'cancelled')
          .map((item) => {
            const start = splitDateTime(item.start_time)
            const isNoShow = item.status === 'no_show'

            return {
              id: item.id,
              appealType: isNoShow ? 'no_show_appeal' : 'cancel',
              label: `${isNoShow ? '爽约' : '已取消'} · ${item.venue_name || '未知场地'} · ${start.date} ${start.time}`
            }
          })

        this.setData({
          pendingBookings,
          appealTargets,
          appealTargetLabels: appealTargets.map((t) => t.label),
          targetIndex: 0
        })
      },
      fail: () => {
        wx.showToast({ title: '网络请求失败，请检查后端是否已启动', icon: 'none' })
      }
    })
  },

  loadAppeals() {
    wx.request({
      url: `${API_BASE}/api/appeals/user/${TEST_USER_ID}`,
      method: 'GET',
      success: (res: any) => {
        if (res.statusCode !== 200 || !res.data || res.data.code !== 200) {
          return
        }

        const appealRecords = (res.data.data || []).map((item: any) => {
          const created = splitDateTime(item.created_at)
          return {
            id: item.id,
            reservationId: item.reservation_id,
            typeText: APPEAL_TYPE_TEXT[item.appeal_type] || item.appeal_type,
            statusText: APPEAL_STATUS_TEXT[item.status] || item.status,
            reason: item.reason,
            adminRemark: item.admin_remark || '',
            time: `${created.date} ${created.time}`
          }
        })

        this.setData({ appealRecords })
      },
      fail: () => {
        // 保持页面可用，不额外打断用户
      }
    })
  },

  cancelBooking(e: any) {
    const id = e.currentTarget.dataset.id

    wx.showModal({
      title: '取消预约',
      content: '确定要取消这条预约吗？',
      success: (res) => {
        if (!res.confirm) return

        wx.showLoading({ title: '取消中...', mask: true })

        wx.request({
          url: `${API_BASE}/api/reservations/${id}?userId=${TEST_USER_ID}`,
          method: 'DELETE',
          success: (apiRes: any) => {
            wx.hideLoading()

            if (apiRes.statusCode === 200) {
              wx.showToast({ title: '取消成功', icon: 'success' })
              this.loadBookings()
              this.loadAppeals()
            } else {
              wx.showModal({
                title: '取消失败',
                content: (apiRes.data && apiRes.data.message) || '后端拒绝了这次取消',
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

  chooseTarget(e: any) {
    this.setData({ targetIndex: Number(e.detail.value) })
  },

  inputReason(e: any) {
    this.setData({ appealReason: e.detail.value })
  },

  submitAppeal() {
    const reason = String(this.data.appealReason || '').trim()
    const targets: AppealTarget[] = this.data.appealTargets
    const target = targets[Number(this.data.targetIndex)]

    if (targets.length === 0) {
      wx.showToast({ title: '暂无可申诉的记录', icon: 'none' })
      return
    }

    if (!reason) {
      wx.showToast({ title: '请填写申诉说明', icon: 'none' })
      return
    }

    wx.showLoading({ title: '提交中...', mask: true })

    wx.request({
      url: `${API_BASE}/api/appeals`,
      method: 'POST',
      header: { 'content-type': 'application/json' },
      data: {
        reservationId: target.id,
        userId: TEST_USER_ID,
        appealType: target.appealType,
        reason
      },
      success: (res: any) => {
        wx.hideLoading()

        if (res.statusCode === 201) {
          wx.showToast({ title: '申诉提交成功', icon: 'success' })
          this.setData({ appealReason: '', targetIndex: 0 })
          this.loadAppeals()
        } else {
          wx.showModal({
            title: '提交失败',
            content: (res.data && res.data.message) || '后端拒绝了这次申诉',
            showCancel: false
          })
        }
      },
      fail: () => {
        wx.hideLoading()
        wx.showToast({ title: '网络请求失败', icon: 'none' })
      }
    })
  },

  goHome() {
    wx.reLaunch({ url: '/pages/index/index' })
  },

  goMyBooking() {
    wx.redirectTo({ url: '/pages/mybooking/mybooking' })
  },

  goCredit() {
    wx.redirectTo({ url: '/pages/credit/credit' })
  }
})
