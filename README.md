# Home Carols Live Tracker

A simple single-page web application for church home carols. One coordinator updates the current carol house location as the group moves from home to home, and anyone joining late can open the site to see the live location and navigate directly there.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. (Optional) Copy `.env.example` to `.env` and customize `COORDINATOR_PIN` and `CHURCH_NAME`:
   ```bash
   cp .env.example .env
   ```
   Default coordinator PIN is `1234` if `.env` is not set.
3. Start the server:
   ```bash
   npm start
   ```
4. Open `http://localhost:3001` in your browser.
