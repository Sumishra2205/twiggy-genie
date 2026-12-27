FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
ENV MONGODB_URI=mongodb://localhost:27017/twiggy_genie

EXPOSE 3001

CMD ["node", "--no-warnings", "dist/server/src/index.js"]
