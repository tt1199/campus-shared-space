
-- 智约校园共享空间预约平台数据库
USE zhiyue;

-- 1. 用户表
CREATE TABLE IF NOT EXISTS users (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    openid VARCHAR(100) UNIQUE,
    student_no VARCHAR(50) UNIQUE,
    name VARCHAR(50) NOT NULL,
    phone VARCHAR(20),
    password_hash VARCHAR(255) NULL,
    role ENUM('student', 'venue_admin', 'college_admin')
        NOT NULL DEFAULT 'student',
    credit_score INT NOT NULL DEFAULT 100,
    no_show_count INT NOT NULL DEFAULT 0,
    suspended_until DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. 场地表
CREATE TABLE IF NOT EXISTS venues (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    location VARCHAR(255) NOT NULL,
    description TEXT,
    image_url VARCHAR(500),
    capacity INT NOT NULL DEFAULT 1,
    open_time TIME NOT NULL,
    close_time TIME NOT NULL,
    status ENUM('available', 'maintenance', 'disabled')
        NOT NULL DEFAULT 'available',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_venue_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. 时段规则表
--    管理后台可配置每天可预约的时段，供预约页展示与规则说明。
CREATE TABLE IF NOT EXISTS time_slot_rules (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(50) NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    min_duration INT NOT NULL DEFAULT 20,
    max_duration INT NOT NULL DEFAULT 180,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    note VARCHAR(255),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_slot_enabled (enabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. 预约表
CREATE TABLE IF NOT EXISTS reservations (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    reservation_no VARCHAR(50) NOT NULL UNIQUE,
    user_id BIGINT NOT NULL,
    venue_id BIGINT NOT NULL,
    start_time DATETIME NOT NULL,
    end_time DATETIME NOT NULL,
    people INT NULL,
    status ENUM(
        'pending',
        'confirmed',
        'checked_in',
        'completed',
        'cancelled',
        'expired',
        'no_show'
    ) NOT NULL DEFAULT 'confirmed',
    cancel_reason VARCHAR(500),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_reservation_user
        FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT fk_reservation_venue
        FOREIGN KEY (venue_id) REFERENCES venues(id),
    INDEX idx_reservation_user (user_id),
    INDEX idx_reservation_venue_time (venue_id, start_time, end_time),
    INDEX idx_reservation_status_time (status, start_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. 签到表
CREATE TABLE IF NOT EXISTS check_ins (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    reservation_id BIGINT NOT NULL UNIQUE,
    check_in_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    check_in_method ENUM('qr_code', 'manual')
        NOT NULL DEFAULT 'qr_code',
    result ENUM('success', 'failed') NOT NULL DEFAULT 'success',
    remark VARCHAR(500),
    CONSTRAINT fk_checkin_reservation
        FOREIGN KEY (reservation_id) REFERENCES reservations(id),
    INDEX idx_checkin_time (check_in_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. 取消与申诉表
CREATE TABLE IF NOT EXISTS appeals (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    reservation_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    appeal_type ENUM('cancel', 'no_show_appeal')
        NOT NULL,
    reason VARCHAR(1000) NOT NULL,
    status ENUM('pending', 'approved', 'rejected')
        NOT NULL DEFAULT 'pending',
    admin_remark VARCHAR(1000),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_at DATETIME NULL,
    CONSTRAINT fk_appeal_reservation
        FOREIGN KEY (reservation_id) REFERENCES reservations(id),
    CONSTRAINT fk_appeal_user
        FOREIGN KEY (user_id) REFERENCES users(id),
    INDEX idx_appeal_user (user_id),
    INDEX idx_appeal_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 查看创建结果
SHOW TABLES;
