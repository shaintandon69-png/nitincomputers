import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("nitin_computer.db");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    description TEXT,
    category TEXT,
    stock INTEGER DEFAULT 0,
    image_url TEXT
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_address TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    total_price REAL NOT NULL,
    status TEXT DEFAULT 'Pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER,
    product_id INTEGER,
    quantity INTEGER,
    price REAL,
    FOREIGN KEY(order_id) REFERENCES orders(id)
  );

  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT
  );
`);

// Seed Admin if not exists
const adminExists = db.prepare("SELECT * FROM admins WHERE username = ?").get("admin");
if (!adminExists) {
  db.prepare("INSERT INTO admins (username, password) VALUES (?, ?)").run("admin", "admin123");
}

// Seed some initial products if empty
const productCount = db.prepare("SELECT COUNT(*) as count FROM products").get() as { count: number };
if (productCount.count === 0) {
  const seedProducts = [
    { name: "Dell XPS 13", price: 999.99, description: "Ultra-thin laptop with InfinityEdge display.", category: "Laptop", stock: 10, image_url: "https://picsum.photos/seed/laptop1/400/300" },
    { name: "HP Pavilion Desktop", price: 599.99, description: "Powerful desktop for home and office.", category: "Desktop", stock: 5, image_url: "https://picsum.photos/seed/desktop1/400/300" },
    { name: "Logitech G502 Mouse", price: 49.99, description: "High-performance gaming mouse.", category: "Accessories", stock: 20, image_url: "https://picsum.photos/seed/mouse1/400/300" },
    { name: "Mechanical Keyboard", price: 89.99, description: "RGB backlit mechanical keyboard.", category: "Accessories", stock: 15, image_url: "https://picsum.photos/seed/keyboard1/400/300" }
  ];
  const insert = db.prepare("INSERT INTO products (name, price, description, category, stock, image_url) VALUES (?, ?, ?, ?, ?, ?)");
  seedProducts.forEach(p => insert.run(p.name, p.price, p.description, p.category, p.stock, p.image_url));
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  
  // Auth
  app.post("/api/admin/login", (req, res) => {
    const { username, password } = req.body;
    const admin = db.prepare("SELECT * FROM admins WHERE username = ? AND password = ?").get(username, password);
    if (admin) {
      res.json({ success: true, user: { username: (admin as any).username } });
    } else {
      res.status(401).json({ success: false, message: "Invalid credentials" });
    }
  });

  // Products
  app.get("/api/products", (req, res) => {
    const products = db.prepare("SELECT * FROM products").all();
    res.json(products);
  });

  app.get("/api/products/:id", (req, res) => {
    const product = db.prepare("SELECT * FROM products WHERE id = ?").get(req.params.id);
    if (product) res.json(product);
    else res.status(404).json({ message: "Product not found" });
  });

  app.post("/api/products", (req, res) => {
    const { name, price, description, category, stock, image_url } = req.body;
    const result = db.prepare("INSERT INTO products (name, price, description, category, stock, image_url) VALUES (?, ?, ?, ?, ?, ?)")
      .run(name, price, description, category, stock, image_url);
    res.json({ id: result.lastInsertRowid });
  });

  app.put("/api/products/:id", (req, res) => {
    const { name, price, description, category, stock, image_url } = req.body;
    db.prepare("UPDATE products SET name = ?, price = ?, description = ?, category = ?, stock = ?, image_url = ? WHERE id = ?")
      .run(name, price, description, category, stock, image_url, req.params.id);
    res.json({ success: true });
  });

  app.delete("/api/products/:id", (req, res) => {
    db.prepare("DELETE FROM products WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  // Orders
  app.post("/api/orders", (req, res) => {
    const { customer_name, customer_phone, customer_address, customer_email, total_price, items } = req.body;
    
    const transaction = db.transaction(() => {
      const orderResult = db.prepare("INSERT INTO orders (customer_name, customer_phone, customer_address, customer_email, total_price) VALUES (?, ?, ?, ?, ?)")
        .run(customer_name, customer_phone, customer_address, customer_email, total_price);
      
      const orderId = orderResult.lastInsertRowid;
      const insertItem = db.prepare("INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)");
      
      for (const item of items) {
        insertItem.run(orderId, item.id, item.quantity, item.price);
        // Update stock
        db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").run(item.quantity, item.id);
      }
      
      return orderId;
    });

    try {
      const orderId = transaction();
      res.json({ success: true, orderId });
    } catch (error) {
      res.status(500).json({ success: false, message: (error as any).message });
    }
  });

  app.get("/api/orders", (req, res) => {
    const orders = db.prepare("SELECT * FROM orders ORDER BY created_at DESC").all();
    res.json(orders);
  });

  app.put("/api/orders/:id/status", (req, res) => {
    const { status } = req.body;
    db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(status, req.params.id);
    res.json({ success: true });
  });

  app.delete("/api/orders/:id", (req, res) => {
    db.prepare("DELETE FROM order_items WHERE order_id = ?").run(req.params.id);
    db.prepare("DELETE FROM orders WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  // Stats
  app.get("/api/stats", (req, res) => {
    const totalProducts = db.prepare("SELECT COUNT(*) as count FROM products").get() as any;
    const totalOrders = db.prepare("SELECT COUNT(*) as count FROM orders").get() as any;
    const totalUsers = db.prepare("SELECT COUNT(DISTINCT customer_email) as count FROM orders").get() as any;
    res.json({
      totalProducts: totalProducts.count,
      totalOrders: totalOrders.count,
      totalUsers: totalUsers.count
    });
  });

  // Users (from orders)
  app.get("/api/users", (req, res) => {
    const users = db.prepare("SELECT DISTINCT customer_name, customer_email, customer_phone FROM orders").all();
    res.json(users);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
