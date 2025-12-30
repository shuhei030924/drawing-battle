const { createServer } = require('http');
const { Server } = require('socket.io');
const next = require('next');

const dev = process.env.NODE_ENV !== 'production';
const hostname = 'localhost';
const port = 3000;

const app = next({ dev, hostname, port });
const handler = app.getRequestHandler();

// お題リスト
const topics = [
  '猫', '犬', '車', '太陽', '家', 'りんご', '魚', '花', 
  'ピザ', '飛行機', '傘', '本', 'ギター', 'ロケット', '雪だるま',
  'ハンバーガー', '富士山', 'サッカーボール', 'アイスクリーム', '虹'
];

// ゲームの状態を管理
const rooms = new Map();

app.prepare().then(() => {
  const httpServer = createServer(handler);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  io.on('connection', (socket) => {
    console.log('ユーザー接続:', socket.id);

    // 部屋を作成
    socket.on('create-room', (playerName) => {
      const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
      rooms.set(roomId, {
        players: [{ id: socket.id, name: playerName, score: 0 }],
        currentDrawer: null,
        currentTopic: null,
        gameStarted: false,
        round: 0,
        maxRounds: 4
      });
      socket.join(roomId);
      socket.emit('room-created', { roomId, playerId: socket.id });
      console.log(`部屋作成: ${roomId} by ${playerName}`);
    });

    // 部屋に参加
    socket.on('join-room', ({ roomId, playerName }) => {
      const room = rooms.get(roomId);
      if (!room) {
        socket.emit('error', '部屋が見つかりません');
        return;
      }
      if (room.players.length >= 2) {
        socket.emit('error', '部屋が満員です');
        return;
      }
      
      room.players.push({ id: socket.id, name: playerName, score: 0 });
      socket.join(roomId);
      
      io.to(roomId).emit('player-joined', { 
        players: room.players,
        playerId: socket.id 
      });
      console.log(`${playerName} が部屋 ${roomId} に参加`);
    });

    // ゲーム開始
    socket.on('start-game', (roomId) => {
      const room = rooms.get(roomId);
      if (!room || room.players.length < 2) return;
      
      room.gameStarted = true;
      room.round = 1;
      room.currentDrawer = room.players[0].id;
      room.currentTopic = topics[Math.floor(Math.random() * topics.length)];
      
      // 描く人にお題を送る
      io.to(room.currentDrawer).emit('your-turn', { topic: room.currentTopic });
      
      // 当てる人に通知
      const guesser = room.players.find(p => p.id !== room.currentDrawer);
      io.to(guesser.id).emit('guess-turn', { drawer: room.players[0].name });
      
      io.to(roomId).emit('game-started', {
        round: room.round,
        maxRounds: room.maxRounds,
        drawer: room.players[0].name
      });
    });

    // 描画データを送信
    socket.on('draw', ({ roomId, drawData }) => {
      socket.to(roomId).emit('draw-update', drawData);
    });

    // キャンバスクリア
    socket.on('clear-canvas', (roomId) => {
      socket.to(roomId).emit('canvas-cleared');
    });

    // 回答を送信
    socket.on('guess', ({ roomId, answer }) => {
      const room = rooms.get(roomId);
      if (!room) return;
      
      const isCorrect = answer.trim().toLowerCase() === room.currentTopic.toLowerCase();
      
      if (isCorrect) {
        // 正解！
        const guesser = room.players.find(p => p.id === socket.id);
        const drawer = room.players.find(p => p.id === room.currentDrawer);
        if (guesser) guesser.score += 10;
        if (drawer) drawer.score += 5;
        
        io.to(roomId).emit('correct-answer', {
          answer: room.currentTopic,
          guesser: guesser?.name,
          players: room.players
        });
        
        // 次のラウンドへ
        setTimeout(() => nextRound(io, roomId, room), 3000);
      } else {
        // 不正解
        io.to(roomId).emit('wrong-answer', { answer, from: socket.id });
      }
    });

    // 切断時
    socket.on('disconnect', () => {
      console.log('ユーザー切断:', socket.id);
      rooms.forEach((room, roomId) => {
        const playerIndex = room.players.findIndex(p => p.id === socket.id);
        if (playerIndex !== -1) {
          room.players.splice(playerIndex, 1);
          io.to(roomId).emit('player-left', { players: room.players });
          if (room.players.length === 0) {
            rooms.delete(roomId);
          }
        }
      });
    });
  });

  function nextRound(io, roomId, room) {
    room.round++;
    
    if (room.round > room.maxRounds) {
      // ゲーム終了
      const winner = room.players.reduce((a, b) => a.score > b.score ? a : b);
      io.to(roomId).emit('game-over', { 
        winner: winner.name, 
        players: room.players 
      });
      room.gameStarted = false;
      return;
    }
    
    // 描く人を交代
    const currentIndex = room.players.findIndex(p => p.id === room.currentDrawer);
    const nextIndex = (currentIndex + 1) % room.players.length;
    room.currentDrawer = room.players[nextIndex].id;
    room.currentTopic = topics[Math.floor(Math.random() * topics.length)];
    
    // 新しいお題を送信
    io.to(room.currentDrawer).emit('your-turn', { topic: room.currentTopic });
    const guesser = room.players.find(p => p.id !== room.currentDrawer);
    io.to(guesser.id).emit('guess-turn', { drawer: room.players[nextIndex].name });
    
    io.to(roomId).emit('new-round', {
      round: room.round,
      maxRounds: room.maxRounds,
      drawer: room.players[nextIndex].name
    });
  }

  httpServer.listen(port, () => {
    console.log(`> Ready on http://${hostname}:${port}`);
  });
});
