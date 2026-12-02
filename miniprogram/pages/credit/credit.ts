
Page({
  data: {
    score: 100,
    level: '信用优秀',
    records: [] as any[]
  },

  onShow() {
    this.loadCredit()
  },

  loadCredit() {
    const records = wx.getStorageSync('creditRecords') || []

    this.setData({
      records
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

  goAppeal() {
    wx.navigateTo({
      url: '/pages/appeal/appeal'
    })
  }
})
