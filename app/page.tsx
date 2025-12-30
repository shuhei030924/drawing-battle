'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';

type Player = {
  id: string;
  name: string;
  score: number;
};

type GameState = 'lobby' | 'waiting' | 'drawing' | 'guessing' | 'result';

export default function Home() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [gameState, setGameState] = useState<GameState>('lobby');
  const [playerName, setPlayerName] = useState('');
  const [roomId, setRoomId] = useState('');
  const [inputRoomId, setInputRoomId] = useState('');
  const [players, setPlayers] = useState<Player[]>([]);
  const [topic, setTopic] = useState('');
  const [guess, setGuess] = useState('');
  const [message, setMessage] = useState('');
  const [round, setRound] = useState(0);
  const [maxRounds, setMaxRounds] = useState(4);
  const [isHost, setIsHost] = useState(false);
  const [winner, setWinner] = useState('');
  const [color, setColor] = useState('#000000');
  const [brushSize, setBrushSize] = useState(5);
  
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingRef = useRef(false);
  const lastPosRef = useRef({ x: 0, y: 0 });

  // Socket接続
  useEffect(() => {
    const newSocket = io();
    setSocket(newSocket);

    newSocket.on('room-created', ({ roomId }) => {
      setRoomId(roomId);
      setIsHost(true);
      setGameState('waiting');
    });

    newSocket.on('player-joined', ({ players }) => {
      setPlayers(players);
    });

    newSocket.on('error', (msg) => {
      setMessage(msg);
    });

    newSocket.on('game-started', ({ round, maxRounds }) => {
      setRound(round);
      setMaxRounds(maxRounds);
      setMessage('');
    });

    newSocket.on('your-turn', ({ topic }) => {
      setTopic(topic);
      setGameState('drawing');
      clearCanvas();
    });

    newSocket.on('guess-turn', ({ drawer }) => {
      setGameState('guessing');
      setMessage(`${drawer} が描いています...`);
      clearCanvas();
    });

    newSocket.on('draw-update', (drawData) => {
      drawOnCanvas(drawData);
    });

    newSocket.on('canvas-cleared', () => {
      clearCanvas();
    });

    newSocket.on('correct-answer', ({ answer, guesser, players }) => {
      setMessage(`🎉 正解！ 「${answer}」 - ${guesser}さんが当てました！`);
      setPlayers(players);
    });

    newSocket.on('wrong-answer', ({ answer }) => {
      setMessage(`❌ 「${answer}」は不正解...`);
      setTimeout(() => setMessage(''), 2000);
    });

    newSocket.on('new-round', ({ round, maxRounds }) => {
      setRound(round);
      setMaxRounds(maxRounds);
    });

    newSocket.on('game-over', ({ winner, players }) => {
      setWinner(winner);
      setPlayers(players);
      setGameState('result');
    });

    newSocket.on('player-left', ({ players }) => {
      setPlayers(players);
      if (players.length < 2) {
        setMessage('相手が退出しました');
        setGameState('waiting');
      }
    });

    return () => {
      newSocket.close();
    };
  }, []);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  const drawOnCanvas = useCallback((data: { x: number; y: number; px: number; py: number; color: string; size: number }) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.beginPath();
    ctx.strokeStyle = data.color;
    ctx.lineWidth = data.size;
    ctx.lineCap = 'round';
    ctx.moveTo(data.px, data.py);
    ctx.lineTo(data.x, data.y);
    ctx.stroke();
  }, []);

  const getPosition = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    
    if ('touches' in e) {
      return {
        x: (e.touches[0].clientX - rect.left) * (canvas.width / rect.width),
        y: (e.touches[0].clientY - rect.top) * (canvas.height / rect.height)
      };
    }
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height)
    };
  };

  const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
    if (gameState !== 'drawing') return;
    e.preventDefault();
    isDrawingRef.current = true;
    lastPosRef.current = getPosition(e);
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawingRef.current || gameState !== 'drawing') return;
    e.preventDefault();

    const pos = getPosition(e);
    const drawData = {
      x: pos.x,
      y: pos.y,
      px: lastPosRef.current.x,
      py: lastPosRef.current.y,
      color,
      size: brushSize
    };

    drawOnCanvas(drawData);
    socket?.emit('draw', { roomId, drawData });
    lastPosRef.current = pos;
  };

  const stopDrawing = () => {
    isDrawingRef.current = false;
  };

  const handleClearCanvas = () => {
    clearCanvas();
    socket?.emit('clear-canvas', roomId);
  };

  const createRoom = () => {
    if (!playerName.trim()) {
      setMessage('名前を入力してください');
      return;
    }
    socket?.emit('create-room', playerName);
  };

  const joinRoom = () => {
    if (!playerName.trim() || !inputRoomId.trim()) {
      setMessage('名前と部屋IDを入力してください');
      return;
    }
    socket?.emit('join-room', { roomId: inputRoomId.toUpperCase(), playerName });
    setRoomId(inputRoomId.toUpperCase());
    setGameState('waiting');
  };

  const startGame = () => {
    socket?.emit('start-game', roomId);
  };

  const submitGuess = () => {
    if (!guess.trim()) return;
    socket?.emit('guess', { roomId, answer: guess });
    setGuess('');
  };

  const resetGame = () => {
    setGameState('lobby');
    setRoomId('');
    setPlayers([]);
    setTopic('');
    setWinner('');
    setRound(0);
    setIsHost(false);
  };

  // ロビー画面
  if (gameState === 'lobby') {
    return (
      <main className="min-h-screen bg-gradient-to-br from-purple-600 to-blue-500 flex flex-col items-center justify-center p-4">
        <h1 className="text-4xl font-bold text-white mb-8">🎨 お絵かきバトル</h1>
        
        <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
          <input
            type="text"
            placeholder="あなたの名前"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            className="w-full p-3 border-2 border-gray-200 rounded-xl mb-4 text-lg"
          />
          
          <button
            onClick={createRoom}
            className="w-full bg-purple-500 text-white py-3 rounded-xl font-bold text-lg mb-4 hover:bg-purple-600 transition"
          >
            部屋を作る
          </button>
          
          <div className="text-center text-gray-400 mb-4">または</div>
          
          <input
            type="text"
            placeholder="部屋ID（6文字）"
            value={inputRoomId}
            onChange={(e) => setInputRoomId(e.target.value.toUpperCase())}
            className="w-full p-3 border-2 border-gray-200 rounded-xl mb-4 text-lg uppercase"
            maxLength={6}
          />
          
          <button
            onClick={joinRoom}
            className="w-full bg-blue-500 text-white py-3 rounded-xl font-bold text-lg hover:bg-blue-600 transition"
          >
            部屋に参加
          </button>
          
          {message && (
            <p className="text-red-500 text-center mt-4">{message}</p>
          )}
        </div>
      </main>
    );
  }

  // 待機画面
  if (gameState === 'waiting') {
    return (
      <main className="min-h-screen bg-gradient-to-br from-purple-600 to-blue-500 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl text-center">
          <h2 className="text-2xl font-bold mb-4">部屋ID</h2>
          <div className="text-4xl font-mono font-bold text-purple-600 mb-6 tracking-widest">
            {roomId}
          </div>
          <p className="text-gray-500 mb-4">このIDを友達に教えてね！</p>
          
          <div className="bg-gray-100 rounded-xl p-4 mb-6">
            <h3 className="font-bold mb-2">参加者 ({players.length}/2)</h3>
            {players.map((p) => (
              <div key={p.id} className="text-lg">{p.name}</div>
            ))}
          </div>
          
          {isHost && players.length >= 2 && (
            <button
              onClick={startGame}
              className="w-full bg-green-500 text-white py-3 rounded-xl font-bold text-lg hover:bg-green-600 transition"
            >
              ゲームスタート！
            </button>
          )}
          
          {!isHost && (
            <p className="text-gray-500">ホストがゲームを開始するのを待っています...</p>
          )}
          
          {message && (
            <p className="text-red-500 mt-4">{message}</p>
          )}
        </div>
      </main>
    );
  }

  // 結果画面
  if (gameState === 'result') {
    return (
      <main className="min-h-screen bg-gradient-to-br from-yellow-400 to-orange-500 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl text-center">
          <h2 className="text-3xl font-bold mb-4">🏆 ゲーム終了！</h2>
          <div className="text-2xl font-bold text-yellow-600 mb-6">
            優勝: {winner}
          </div>
          
          <div className="bg-gray-100 rounded-xl p-4 mb-6">
            <h3 className="font-bold mb-2">最終スコア</h3>
            {players.sort((a, b) => b.score - a.score).map((p, i) => (
              <div key={p.id} className="flex justify-between text-lg py-1">
                <span>{i === 0 ? '🥇' : '🥈'} {p.name}</span>
                <span className="font-bold">{p.score}pt</span>
              </div>
            ))}
          </div>
          
          <button
            onClick={resetGame}
            className="w-full bg-purple-500 text-white py-3 rounded-xl font-bold text-lg hover:bg-purple-600 transition"
          >
            ロビーに戻る
          </button>
        </div>
      </main>
    );
  }

  // ゲーム画面（描く / 当てる）
  return (
    <main className="min-h-screen bg-gray-100 flex flex-col">
      {/* ヘッダー */}
      <div className="bg-white shadow p-3 flex justify-between items-center">
        <div className="text-sm">
          <span className="font-bold">Round {round}/{maxRounds}</span>
        </div>
        <div className="flex gap-4">
          {players.map((p) => (
            <div key={p.id} className="text-sm">
              {p.name}: <span className="font-bold">{p.score}pt</span>
            </div>
          ))}
        </div>
      </div>

      {/* お題 or メッセージ */}
      <div className="bg-purple-500 text-white text-center py-3">
        {gameState === 'drawing' ? (
          <span className="text-xl font-bold">お題: 「{topic}」を描いてね！</span>
        ) : (
          <span className="text-lg">{message || '相手の絵を見て当てよう！'}</span>
        )}
      </div>

      {/* キャンバス */}
      <div className="flex-1 flex items-center justify-center p-2 bg-gray-200">
        <canvas
          ref={canvasRef}
          width={350}
          height={350}
          className="bg-white rounded-lg shadow-lg touch-none"
          style={{ maxWidth: '100%', maxHeight: '60vh' }}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
        />
      </div>

      {/* 描画ツール or 回答欄 */}
      <div className="bg-white p-4 shadow-lg">
        {gameState === 'drawing' ? (
          <div className="flex items-center justify-center gap-4 flex-wrap">
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-12 h-12 rounded cursor-pointer"
            />
            <div className="flex items-center gap-2">
              <span className="text-sm">細</span>
              <input
                type="range"
                min="2"
                max="20"
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="w-24"
              />
              <span className="text-sm">太</span>
            </div>
            <button
              onClick={() => setColor('#FFFFFF')}
              className="px-4 py-2 bg-gray-200 rounded-lg font-bold"
            >
              消しゴム
            </button>
            <button
              onClick={handleClearCanvas}
              className="px-4 py-2 bg-red-500 text-white rounded-lg font-bold"
            >
              全消し
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="答えを入力..."
              value={guess}
              onChange={(e) => setGuess(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submitGuess()}
              className="flex-1 p-3 border-2 border-gray-200 rounded-xl text-lg"
            />
            <button
              onClick={submitGuess}
              className="px-6 bg-purple-500 text-white rounded-xl font-bold"
            >
              回答！
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
