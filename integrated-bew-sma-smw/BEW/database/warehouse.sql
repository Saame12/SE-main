CREATE TABLE IF NOT EXISTS wm_suppliers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL UNIQUE,
  contact VARCHAR(255) NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_inventory (
  product_id INT PRIMARY KEY,
  on_hand INT NOT NULL DEFAULT 0,
  reserved INT NOT NULL DEFAULT 0,
  blocked INT NOT NULL DEFAULT 0,
  average_cost DECIMAL(18,4) NOT NULL DEFAULT 0,
  FOREIGN KEY (product_id) REFERENCES products(id),
  CHECK (reserved >= 0 AND blocked >= 0 AND on_hand >= reserved + blocked AND average_cost >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_product_suppliers (
  product_id INT NOT NULL,
  supplier_id INT NOT NULL,
  PRIMARY KEY (product_id, supplier_id),
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (supplier_id) REFERENCES wm_suppliers(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_receipts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  operation_key CHAR(36) NOT NULL UNIQUE,
  supplier_id INT NOT NULL,
  supplier_name VARCHAR(160) NOT NULL,
  reference VARCHAR(100) NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  actor_id INT NULL,
  actor_name VARCHAR(120) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (supplier_id) REFERENCES wm_suppliers(id),
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_receipt_lines (
  receipt_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  unit_cost DECIMAL(14,0) NOT NULL CHECK (unit_cost >= 0),
  average_before DECIMAL(18,4) NOT NULL,
  average_after DECIMAL(18,4) NOT NULL,
  PRIMARY KEY (receipt_id, product_id),
  FOREIGN KEY (receipt_id) REFERENCES wm_receipts(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  store_id INT NOT NULL,
  actor_id INT NULL,
  actor_name VARCHAR(120) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  status ENUM('pending','under_review','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  decision_reason VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  resolved_at DATETIME NULL,
  INDEX wm_requests_cooldown (store_id, status, resolved_at),
  FOREIGN KEY (store_id) REFERENCES stores(id),
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_request_lines (
  request_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  shortage INT NULL,
  PRIMARY KEY (request_id, product_id),
  FOREIGN KEY (request_id) REFERENCES wm_requests(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_request_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  actor_id INT NULL,
  actor_name VARCHAR(120) NOT NULL,
  event VARCHAR(30) NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (request_id) REFERENCES wm_requests(id),
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wm_movements (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  store_id INT NULL,
  actor_id INT NULL,
  actor_name VARCHAR(120) NOT NULL,
  type ENUM('receipt','transfer','count') NOT NULL,
  source_id INT NULL,
  before_quantity INT NOT NULL,
  after_quantity INT NOT NULL,
  note VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (store_id) REFERENCES stores(id),
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
