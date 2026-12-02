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

    const venues: any = {
      '1': {
        name: '场地A · 讨论室',
        location: '图书馆2层',
        capacity: 6
      },

      '2': {
        name: '场地B · 自习室',
        location: '教学楼A区',
        capacity: 4
      },

      '3': {
        name: '场地C · 会议室',
        location: '教学楼B区',
        capacity: 8
      }
    }

    const id = options.id || '1'
    const venue = venues[id] || venues['1']

    const now = new Date()
    const max = new Date(now)

    max.setDate(max.getDate() + 3)

    const formatDate = (date: Date) => {
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')

      return `${year}-${month}-${day}`
    }

    this.setData({
      venueId: Number(id),
      venueName: venue.name,
      location: venue.location,
      capacity: venue.capacity,

      today: formatDate(now),
      maxDate: formatDate(max),
      date: formatDate(now)
    })

  },

  onDateChange(e: any) {
    this.setData({
      date: e.detail.value
    })
  },

  onStartChange(e: any) {
    this.setData({
      startTime: e.detail.value
    })
  },

  onEndChange(e: any) {
    this.setData({
      endTime: e.detail.value
    })
  },

  onPeopleChange(e: any) {
    this.setData({
      people: e.detail.value
    })
  },

  onReasonChange(e: any) {
    this.setData({
      reason: e.detail.value
    })
  },

  submitBooking() {

    const {
      date,
      startTime,
      endTime,
      people,
      capacity
    } = this.data

    if (!people || Number(people) < 1) {
      wx.showToast({
        title: '请输入正确人数',
        icon: 'none'
      })
      return
    }

    if (Number(people) > capacity) {
      wx.showToast({
        title: '超过场地最大容量',
        icon: 'none'
      })
      return
    }

    const start = startTime.split(':').map(Number)
    const end = endTime.split(':').map(Number)

    const startMinutes = start[0] * 60 + start[1]
    const endMinutes = end[0] * 60 + end[1]

    const duration = endMinutes - startMinutes

    if (duration <= 0) {
      wx.showToast({
        title: '结束时间必须晚于开始时间',
        icon: 'none'
      })
      return
    }

    if (start[1] % 20 !== 0 || end[1] % 20 !== 0) {
      wx.showToast({
        title: '时间必须符合20分钟粒度',
        icon: 'none'
      })
      return
    }

    if (duration > 180) {
      wx.showToast({
        title: '单次预约不能超过3小时',
        icon: 'none'
      })
      return
    }

    const now = new Date()
    const selectedDate = new Date(date + 'T00:00:00')

    const today = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    )

    const lastDate = new Date(today)
    lastDate.setDate(lastDate.getDate() + 3)

    if (
      selectedDate < today ||
      selectedDate > lastDate
    ) {
      wx.showToast({
        title: '只能提前3天预约',
        icon: 'none'
      })
      return
    }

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

          const bookings: any[] =
            wx.getStorageSync('bookings') || []
        
          const newBooking = {
            id: 'ZY' + Date.now(),
        
            venueId: this.data.venueId,
        
            venueName: this.data.venueName,
        
            location: this.data.location,
        
            date: date,
        
            startTime: startTime,
        
            endTime: endTime,
        
            people: people,
        
            reason: this.data.reason,
        
            status: '待使用'
          }
        
          bookings.unshift(newBooking)
        
          wx.setStorageSync('bookings', bookings)
        
          wx.showToast({
            title: '预约提交成功',
            icon: 'success'
          })
        
          setTimeout(() => {
            wx.redirectTo({
              url: '/pages/mybooking/mybooking'
            })
          }, 800)
        
        }

      }
    })

  }

})