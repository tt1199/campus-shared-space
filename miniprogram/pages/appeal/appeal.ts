
Page({
  data: {
    pendingBookings: [] as any[],
    appealTypes: ['爽约记录申诉', '信用分扣除申诉', '预约异常申诉', '其他问题'],
    typeIndex: 0,
    appealReason: ''
  },

  onShow() {
    this.loadBookings()
  },

  loadBookings() {
    const bookings = wx.getStorageSync('bookings') || []

    const pendingBookings = bookings.filter((item: any) => {
      return item.status === '待使用'
    })

    this.setData({
      pendingBookings
    })
  },

  cancelBooking(e: any) {
    const id = e.currentTarget.dataset.id

    wx.showModal({
      title: '取消预约',
      content: '确定要取消这条预约吗？',
      success: (res) => {
        if (res.confirm) {
          const bookings = wx.getStorageSync('bookings') || []

          const updated = bookings.map((item: any) => {
            if (item.id === id) {
              return {
                ...item,
                status: '已取消'
              }
            }
            return item
          })

          wx.setStorageSync('bookings', updated)

          wx.showToast({
            title: '取消成功',
            icon: 'success'
          })

          this.loadBookings()
        }
      }
    })
  },

  chooseType(e: any) {
    this.setData({
      typeIndex: Number(e.detail.value)
    })
  },

  inputReason(e: any) {
    this.setData({
      appealReason: e.detail.value
    })
  },

  submitAppeal() {
    const reason = this.data.appealReason.trim()

    if (!reason) {
      wx.showToast({
        title: '请填写申诉说明',
        icon: 'none'
      })
      return
    }

    const appeals = wx.getStorageSync('appeals') || []

    appeals.unshift({
      id: Date.now(),
      type: this.data.appealTypes[this.data.typeIndex],
      reason,
      time: new Date().toLocaleString(),
      status: '待处理'
    })

    wx.setStorageSync('appeals', appeals)

    wx.showToast({
      title: '申诉提交成功',
      icon: 'success'
    })

    this.setData({
      appealReason: '',
      typeIndex: 0
    })
  },

  goHome() {
    wx.reLaunch({
      url: '/pages/index/index'
    })
  },

  goMyBooking() {
    wx.navigateTo({
      url: '/pages/mybooking/mybooking'
    })
  },

  goCredit() {
    wx.navigateTo({
      url: '/pages/credit/credit'
    })
  }
})
