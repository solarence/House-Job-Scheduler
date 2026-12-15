FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --production

COPY . .

# Create directory for persistent JSON database
RUN mkdir -p /app/data

ENV PORT=8182
EXPOSE 8182

CMD ["npm", "start"]