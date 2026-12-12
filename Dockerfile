FROM node:24-alpine
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm install
COPY . .
CMD npx nodemon -L -e js,yaml,html --inspect=0.0.0.0 index.js --host $HOST --port $NODE_DOCKER_PORT --cache $PHOTO_DIR
