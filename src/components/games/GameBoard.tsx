import React from 'react';
import { RotateCcw, Trophy } from 'lucide-react';
import type {
  ConnectFourState,
  GameRoomView,
  MultiplayerQuizState,
  RockPaperScissorsState,
  RpsChoice,
  TicTacToeState,
} from '../../types/shared.ts';

interface GameBoardProps {
  room: GameRoomView;
  currentUserId: number;
  onMove: (move: Record<string, unknown>) => void;
  onRematch: () => void;
}

export const GameBoard: React.FC<GameBoardProps> = ({
  room,
  currentUserId,
  onMove,
  onRematch,
}) => {
  const myRole: 'host' | 'guest' = room.hostId === currentUserId ? 'host' : 'guest';
  const waitingForGuest = !room.guestId;

  const renderWinnerBanner = (winner: 'host' | 'guest' | 'draw' | null) => {
    if (!winner) return null;
    const text =
      winner === 'draw'
        ? 'Match ended in a draw'
        : winner === myRole
          ? 'You won this match'
          : `${winner === 'host' ? room.hostName : room.guestName ?? 'Opponent'} won this match`;

    return (
      <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Trophy className="w-5 h-5 text-amber-500" />
          <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            {text}
          </span>
        </div>
        <button
          type="button"
          onClick={onRematch}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Play Again</span>
        </button>
      </div>
    );
  };

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
      {/* Scoreboard Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            Room {room.roomCode} · {room.gameType.replace(/_/g, ' ').toUpperCase()}
          </p>
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
            {room.hostName} vs {room.guestName ?? 'Waiting for opponent...'}
          </h3>
        </div>

        <div className="flex items-center gap-4 font-mono text-sm tabular-nums">
          <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <span className="text-slate-500 dark:text-slate-400">{room.hostName}: </span>
            <strong className="text-slate-900 dark:text-white">{room.hostScore}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <span className="text-slate-500 dark:text-slate-400">
              {room.guestName ?? 'Guest'}:{' '}
            </span>
            <strong className="text-slate-900 dark:text-white">{room.guestScore}</strong>
          </div>
        </div>
      </div>

      {waitingForGuest && (
        <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">
          Share room code <strong className="font-mono text-slate-900 dark:text-white">{room.roomCode}</strong> with your peer or wait for them to accept the invitation.
        </div>
      )}

      {/* 1. TIC-TAC-TOE */}
      {room.gameType === 'tic_tac_toe' && (() => {
        const s = room.state as TicTacToeState;
        const isMyTurn = !waitingForGuest && s.winner === null && s.currentTurn === myRole;
        return (
          <div className="space-y-4">
            {renderWinnerBanner(s.winner)}
            {s.winner === null && !waitingForGuest && (
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {isMyTurn
                  ? `Your turn (${myRole === 'host' ? 'X' : 'O'})`
                  : `Waiting for ${s.currentTurn === 'host' ? room.hostName : room.guestName}...`}
              </p>
            )}
            <div className="grid grid-cols-3 gap-3 max-w-xs mx-auto">
              {s.board.map((cell, idx) => {
                const isWinCell = s.winningLine?.includes(idx) ?? false;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!isMyTurn || cell !== null}
                    onClick={() => onMove({ cellIndex: idx })}
                    className={`h-24 rounded-xl border text-3xl font-display font-bold transition-transform active:scale-95 flex items-center justify-center ${
                      isWinCell
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-blue-500 disabled:hover:border-slate-200 dark:disabled:hover:border-slate-800'
                    } ${cell === 'X' ? 'text-blue-600 dark:text-cyan-400' : 'text-indigo-600 dark:text-indigo-400'}`}
                  >
                    {cell}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 2. ROCK PAPER SCISSORS */}
      {room.gameType === 'rock_paper_scissors' && (() => {
        const s = room.state as RockPaperScissorsState;
        const myCommitted = myRole === 'host' ? s.hostCommitted : s.guestCommitted;
        const oppCommitted = myRole === 'host' ? s.guestCommitted : s.hostCommitted;
        const choices: Array<{ id: RpsChoice; label: string }> = [
          { id: 'rock', label: 'Rock' },
          { id: 'paper', label: 'Paper' },
          { id: 'scissors', label: 'Scissors' },
        ];
        return (
          <div className="space-y-5">
            {renderWinnerBanner(s.winner)}
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Round {s.round} of {s.maxRounds}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {oppCommitted ? 'Opponent locked in' : 'Waiting for opponent move'}
              </span>
            </div>

            {s.winner === null && (
              <div className="grid grid-cols-3 gap-3 max-w-md mx-auto">
                {choices.map((c) => {
                  const chosen =
                    (myRole === 'host' ? s.hostChoice : s.guestChoice) === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={waitingForGuest || myCommitted}
                      onClick={() => onMove({ choice: c.id })}
                      className={`py-5 px-3 rounded-xl border text-sm font-semibold transition-colors min-h-[56px] ${
                        chosen
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-blue-500'
                      } disabled:opacity-60`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            )}

            {s.history.length > 0 && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {s.history.map((h) => (
                  <div key={h.round} className="px-4 py-2.5 flex items-center justify-between">
                    <span className="font-mono text-slate-500">Round {h.round}</span>
                    <span className="capitalize">
                      {room.hostName}: <strong>{h.hostChoice}</strong> vs{' '}
                      {room.guestName ?? 'Guest'}: <strong>{h.guestChoice}</strong>
                    </span>
                    <span className="font-semibold capitalize">
                      {h.winner === 'draw'
                        ? 'Draw'
                        : h.winner === 'host'
                          ? room.hostName
                          : room.guestName ?? 'Guest'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* 3. CONNECT FOUR */}
      {room.gameType === 'connect_four' && (() => {
        const s = room.state as ConnectFourState;
        const isMyTurn = !waitingForGuest && s.winner === null && s.currentTurn === myRole;
        return (
          <div className="space-y-4">
            {renderWinnerBanner(s.winner)}
            {s.winner === null && !waitingForGuest && (
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {isMyTurn
                  ? `Your turn (${myRole === 'host' ? 'Red' : 'Amber'}) — tap any column to drop a disc`
                  : `Waiting for ${s.currentTurn === 'host' ? room.hostName : room.guestName}...`}
              </p>
            )}
            <div className="max-w-lg mx-auto p-3 rounded-xl bg-blue-950 dark:bg-slate-950 border border-blue-900 dark:border-slate-800">
              <div className="grid grid-cols-7 gap-2">
                {s.board.map((row, rIdx) =>
                  row.map((cell, cIdx) => {
                    const isWin =
                      s.winningCells?.some(([wr, wc]) => wr === rIdx && wc === cIdx) ?? false;
                    return (
                      <button
                        key={`${rIdx}-${cIdx}`}
                        type="button"
                        disabled={!isMyTurn}
                        onClick={() => onMove({ col: cIdx })}
                        aria-label={`Column ${cIdx + 1} Row ${rIdx + 1}`}
                        className={`aspect-square rounded-full min-h-[38px] transition-transform active:scale-95 border-2 ${
                          isWin ? 'border-white ring-2 ring-cyan-400' : 'border-blue-900/60'
                        } ${
                          cell === 'R'
                            ? 'bg-rose-500'
                            : cell === 'Y'
                              ? 'bg-amber-400'
                              : 'bg-slate-900/90 hover:bg-slate-800'
                        }`}
                      />
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 4. MULTIPLAYER QUIZ */}
      {room.gameType === 'quiz' && (() => {
        const s = room.state as MultiplayerQuizState;
        const myAnswer = myRole === 'host' ? s.hostAnswer : s.guestAnswer;
        const oppAnswer = myRole === 'host' ? s.guestAnswer : s.hostAnswer;
        return (
          <div className="space-y-5">
            {renderWinnerBanner(s.winner)}

            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span>
                Question {s.currentQuestionIndex + 1} / {s.totalQuestions} · {s.question.category}
              </span>
              <span>
                Points: {room.hostName} {s.hostPoints} · {room.guestName ?? 'Guest'} {s.guestPoints}
              </span>
            </div>

            <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {s.question.question}
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {s.question.options.map((opt, idx) => {
                  const isMine = myAnswer === idx;
                  const isCorrect = s.revealedCorrectIndex === idx;
                  const isWrongMine =
                    s.revealedCorrectIndex !== null && isMine && s.revealedCorrectIndex !== idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={waitingForGuest || myAnswer !== null || s.finished}
                      onClick={() => onMove({ action: 'answer', answerIndex: idx })}
                      className={`p-3.5 rounded-lg border text-left text-sm font-medium transition-colors min-h-[48px] ${
                        isCorrect
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                          : isWrongMine
                            ? 'bg-red-50 dark:bg-red-950/40 border-red-500 text-red-700 dark:text-red-300'
                            : isMine
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-500'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {myAnswer === null
                    ? 'Select an answer'
                    : oppAnswer === null
                      ? 'Waiting for opponent to answer...'
                      : 'Both answered'}
                </span>
                {s.revealedCorrectIndex !== null && !s.finished && (
                  <button
                    type="button"
                    onClick={() => onMove({ action: 'next' })}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
                  >
                    Next Question
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
