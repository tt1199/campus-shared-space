Page({

  data: {
    tabs: ['全部', '待使用', '已完成', '已取消'],
    currentTab: 0,
    bookings: [],
    filteredBookings: []
  },

  onShow() {
    this.loadBookings()
  },

  loadBookings() {
    const bookings = wx.getStorageSync('bookings') || []

    this.setData({
      bookings: bookings
    })

    this.filterBookings()
  },

  changeTab(e: any) {
    this.setData({
      currentTab: Number(e.currentTarget.dataset.index)
    })

    this.filterBookings()
  },

  filterBookings() {
    const { bookings, currentTab } = this.data

    const statusMap = ['全部', '待使用', '已完成', '已取消']

    const status = statusMap[currentTab]

    const result = status === '全部'
      ? bookings
      : bookings.filter((item: any) => item.status === status)

    this.setData({
      filteredBookings: result
    })
  },

  cancelBooking(e: any) {
    const id = e.currentTarget.dataset.id

    wx.showModal({
      title: '取消预约',
      content: '确定要取消这条预约记录吗？',

      success: (res) => {
        if (res.confirm) {
          const bookings: any[] = wx.getStorageSync('bookings') || []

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

          this.loadBookings()

          wx.showToast({
            title: '取消成功',
            icon: 'success'
          })
        }
      }
    })
  },

  goCheckin(e: any) {

    const id = e.currentTarget.dataset.id
  
    wx.navigateTo({
      url: `/pages/checkin/checkin?id=${id}`
    })
  
  },

  goHome() {

    wx.reLaunch({
      url: '/pages/index/index'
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