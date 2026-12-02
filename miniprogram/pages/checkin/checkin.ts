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
    checkedIn: false
  },

  onLoad(options: any) {

    const id = options.id || ''

    const bookings: any[] =
      wx.getStorageSync('bookings') || []

    const booking = bookings.find(
      item => item.id === id
    )

    if (!booking) {
      wx.showToast({
        title: '未找到预约记录',
        icon: 'none'
      })

      return
    }

    this.setData({
      bookingId: id,
      booking: booking,
      checkedIn: booking.status === '已完成'
    })

  },

  scanCheckin() {

    const bookings: any[] =
      wx.getStorageSync('bookings') || []

    const index = bookings.findIndex(
      item => item.id === this.data.bookingId
    )

    if (index === -1) {
      wx.showToast({
        title: '预约记录不存在',
        icon: 'none'
      })
      return
    }

    if (bookings[index].status !== '待使用') {
      wx.showToast({
        title: '当前预约无法签到',
        icon: 'none'
      })
      return
    }

    wx.showModal({
      title: '模拟扫码签到',
      content: '确认完成本次场地签到吗？',

      success: (res) => {

        if (res.confirm) {

          bookings[index].status = '已完成'
          bookings[index].checkinTime = new Date().toLocaleString()

          wx.setStorageSync('bookings', bookings)

          this.setData({
            checkedIn: true,
            booking: bookings[index]
          })

          wx.showToast({
            title: '签到成功',
            icon: 'success'
          })

        }

      }
    })

  }

})