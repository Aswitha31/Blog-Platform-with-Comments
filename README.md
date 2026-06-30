# Blog Platform with Comments

A full-stack blogging platform with user authentication, post management, and comments built with Express, SQLite, and a simple frontend.

## Features
- User registration and login
- Create, edit, and delete blog posts
- Comment on posts
- RESTful APIs with SQLite persistence

## Run locally
1. Install dependencies: npm install
2. Start the server: npm start
3. Open http://localhost:3000

## API overview
- POST /api/register
- POST /api/login
- GET /api/posts
- POST /api/posts
- PUT /api/posts/:id
- DELETE /api/posts/:id
- POST /api/posts/:id/comments
- DELETE /api/comments/:id
