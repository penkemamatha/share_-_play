import { describe, expect, it } from 'vitest';
import {
  applyConnectFourMove,
  applyQuizMove,
  applyRockPaperScissorsMove,
  applyTicTacToeMove,
  createInitialGameState,
  QUIZ_BANK,
  sanitizeStateForClient,
} from '../src/server/gameEngine.ts';
import type {
  ConnectFourState,
  MultiplayerQuizState,
  RockPaperScissorsState,
  TicTacToeState,
} from '../src/types/shared.ts';

describe('Multiplayer Server Game Engine', () => {
  it('enforces turns and detects wins in Tic-Tac-Toe', () => {
    let state = createInitialGameState('tic_tac_toe') as TicTacToeState;

    // Guest cannot move first
    expect(() => applyTicTacToeMove(state, 'guest', 0)).toThrow('Not your turn.');

    state = applyTicTacToeMove(state, 'host', 0).nextState;
    state = applyTicTacToeMove(state, 'guest', 3).nextState;
    state = applyTicTacToeMove(state, 'host', 1).nextState;
    state = applyTicTacToeMove(state, 'guest', 4).nextState;
    const winRes = applyTicTacToeMove(state, 'host', 2);

    expect(winRes.finished).toBe(true);
    expect(winRes.roundWinner).toBe('host');
    expect(winRes.nextState.winningLine).toEqual([0, 1, 2]);
  });

  it('hides opponent choice until both players commit in Rock Paper Scissors', () => {
    let state = createInitialGameState('rock_paper_scissors') as RockPaperScissorsState;
    state = applyRockPaperScissorsMove(state, 'host', 'rock').nextState;

    const guestView = sanitizeStateForClient(
      'rock_paper_scissors',
      state,
      'guest'
    ) as RockPaperScissorsState;
    expect(guestView.hostCommitted).toBe(true);
    expect(guestView.hostChoice).toBeNull();

    const roundRes = applyRockPaperScissorsMove(state, 'guest', 'scissors');
    expect(roundRes.nextState.lastRoundWinner).toBe('host');
    expect(roundRes.nextState.history).toHaveLength(1);
  });

  it('detects vertical 4-in-a-row in Connect Four', () => {
    let state = createInitialGameState('connect_four') as ConnectFourState;
    for (let i = 0; i < 3; i++) {
      state = applyConnectFourMove(state, 'host', 2).nextState;
      state = applyConnectFourMove(state, 'guest', 3).nextState;
    }
    const winRes = applyConnectFourMove(state, 'host', 2);
    expect(winRes.finished).toBe(true);
    expect(winRes.roundWinner).toBe('host');
    expect(winRes.nextState.winningCells?.length).toBe(4);
  });

  it('scores Multiplayer Quiz answers accurately across players', () => {
    let state = createInitialGameState('quiz') as MultiplayerQuizState;
    const correctIdx = QUIZ_BANK[0].correctIndex;
    const wrongIdx = (correctIdx + 1) % 4;

    state = applyQuizMove(state, 'host', { action: 'answer', answerIndex: correctIdx }).nextState;
    state = applyQuizMove(state, 'guest', { action: 'answer', answerIndex: wrongIdx }).nextState;

    expect(state.hostPoints).toBe(10);
    expect(state.guestPoints).toBe(0);
    expect(state.revealedCorrectIndex).toBe(correctIdx);
  });
});
