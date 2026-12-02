Page({

  data: {

    today: '',
    maxDate: '',
    date: '',

    types: [
      '全部类型',
      '自习室',
      '讨论室',
      '会议室'
    ],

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

    ]

  },

  onLoad() {

    const now = new Date()

    const today = this.formatDate(now)

    const max = new Date(now)

    max.setDate(max.getDate() + 3)

    this.setData({

      today: today,

      maxDate: this.formatDate(max),

      date: today

    })

  },

  formatDate(date: Date): string {

    const year = date.getFullYear()

    const month = String(
      date.getMonth() + 1
    ).padStart(2, '0')

    const day = String(
      date.getDate()
    ).padStart(2, '0')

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

  searchVenue() {

    const selectedType =
      this.data.types[this.data.typeIndex]

    const venues = [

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
      ? venues
      : venues.filter(item => item.type === selectedType)

    this.setData({

      venues: result

    })

    wx.showToast({

      title: '查询完成',

      icon: 'success'

    })

  },

  goBooking(e: any) {

    const id = e.currentTarget.dataset.id

    wx.navigateTo({

      url: `/pages/booking/booking?id=${id}`,

      fail: () => {

        wx.showToast({

          title: '预约页面下一步创建',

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
  },

})