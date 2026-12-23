# MiniSocial

A simple social media web app.

## Features
- Register, login and logout
- User profiles with an editable bio
- Create and delete posts
- Comment on posts
- Like and unlike posts
- Follow and unfollow users, with a "Following" feed

## Tech Stack
- Frontend: HTML, CSS, JavaScript (no framework)
- Backend: Node.js with Express.js
- Database: SQLite (built into Node.js)

## How to Run
Requires Node.js 22.13 or newer.

```bash
npm install
npm start
```

Then open http://localhost:3000

## Project Structure
```
mini-social-app/
├── server.js        Backend and API routes
├── database.js      Database tables
├── package.json     Project details and dependency
├── .gitignore       Files Git should skip
├── README.md        This file
└── public/
    ├── index.html   Page structure
    ├── style.css    Design
    └── app.js       Frontend logic
```

## Database Tables
| Table | Stores |
|---|---|
| users | username, hashed password, bio |
| posts | text of each post and its author |
| comments | comments on posts |
| likes | who liked which post |
| followers | who follows whom |
| sessions | who is logged in |
