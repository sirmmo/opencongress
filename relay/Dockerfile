# The envoy relay with a game's scenarios: build from a folder holding this engine's src/ and relay/
# and the game's scenario folders in game/ (see the game's tools/relay-image.sh).
FROM node:22-slim
WORKDIR /app
COPY src ./src
COPY relay ./relay
COPY game ./game
ENV GAME_DIR=/app/game PORT=8080
USER node
EXPOSE 8080
CMD ["node", "relay/server.mjs"]
