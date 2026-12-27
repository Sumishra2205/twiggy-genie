FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
# Set MONGODB_URI (MongoDB Atlas mongodb+srv://...) in Render/Railway environment variables.

EXPOSE 3001

CMD ["node", "--no-warnings", "dist/server/src/index.js"]
