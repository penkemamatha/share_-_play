import type {
  ConnectFourState,
  GameType,
  MultiplayerQuizState,
  QuizQuestion,
  RockPaperScissorsState,
  RpsChoice,
  TicTacToeState,
} from '../types/shared.ts';

export const QUIZ_BANK: Array<QuizQuestion & { correctIndex: number }> = [
  {
    id: 1,
    category: 'Networking',
    question: 'Which protocol enables direct browser-to-browser file transfer via DataChannels?',
    options: ['WebRTC', 'SMTP', 'SNMP', 'FTP'],
    correctIndex: 0,
  },
  {
    id: 2,
    category: 'Cryptography',
    question: 'Which hash algorithm produces a 256-bit digest for verifying file integrity?',
    options: ['CRC32', 'SHA-256', 'Base64', 'ROT13'],
    correctIndex: 1,
  },
  {
    id: 3,
    category: 'WebRTC',
    question: 'What does ICE stand for in WebRTC peer connection establishment?',
    options: [
      'Internal Cache Engine',
      'Interactive Connectivity Establishment',
      'Instant Channel Encryption',
      'Internet Control Exchange',
    ],
    correctIndex: 1,
  },
  {
    id: 4,
    category: 'Gaming',
    question: 'In a standard Connect Four board, how many columns and rows are there?',
    options: ['6 columns x 5 rows', '8 columns x 8 rows', '7 columns x 6 rows', '9 columns x 6 rows'],
    correctIndex: 2,
  },
  {
    id: 5,
    category: 'Architecture',
    question: 'Which browser storage API persists large binary file chunks across page reloads?',
    options: ['sessionStorage', 'Cookies', 'IndexedDB', 'URL Hash'],
    correctIndex: 2,
  },
];

export type AnyGameState =
  | TicTacToeState
  | RockPaperScissorsState
  | ConnectFourState
  | MultiplayerQuizState;

export function createInitialGameState(gameType: GameType): AnyGameState {
  switch (gameType) {
    case 'tic_tac_toe':
      return {
        board: Array(9).fill(null),
        currentTurn: 'host',
        winner: null,
        winningLine: null,
      };
    case 'rock_paper_scissors':
      return {
        round: 1,
        maxRounds: 3,
        hostChoice: null,
        guestChoice: null,
        hostCommitted: false,
        guestCommitted: false,
        lastRoundWinner: null,
        winner: null,
        history: [],
      };
    case 'connect_four':
      return {
        board: Array.from({ length: 6 }, () => Array(7).fill(null)),
        currentTurn: 'host',
        winner: null,
        winningCells: null,
      };
    case 'quiz': {
      const q0 = QUIZ_BANK[0];
      return {
        currentQuestionIndex: 0,
        totalQuestions: QUIZ_BANK.length,
        question: {
          id: q0.id,
          category: q0.category,
          question: q0.question,
          options: q0.options,
        },
        hostAnswer: null,
        guestAnswer: null,
        hostPoints: 0,
        guestPoints: 0,
        revealedCorrectIndex: null,
        winner: null,
        finished: false,
      };
    }
  }
}

export function sanitizeStateForClient(
  gameType: GameType,
  state: AnyGameState,
  role: 'host' | 'guest'
): AnyGameState {
  if (gameType === 'rock_paper_scissors') {
    const rps = state as RockPaperScissorsState;
    // Hide opponent choice until both have committed!
    const bothCommitted = rps.hostCommitted && rps.guestCommitted;
    if (!bothCommitted) {
      return {
        ...rps,
        hostChoice: role === 'host' ? rps.hostChoice : null,
        guestChoice: role === 'guest' ? rps.guestChoice : null,
      };
    }
  }
  return state;
}

const TTT_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export function applyTicTacToeMove(
  state: TicTacToeState,
  role: 'host' | 'guest',
  cellIndex: number
): { nextState: TicTacToeState; finished: boolean; roundWinner: 'host' | 'guest' | 'draw' | null } {
  if (state.winner !== null) {
    throw new Error('Game round is already finished.');
  }
  if (state.currentTurn !== role) {
    throw new Error('Not your turn.');
  }
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex > 8) {
    throw new Error('Invalid board cell.');
  }
  if (state.board[cellIndex] !== null) {
    throw new Error('Cell is already occupied.');
  }

  const nextBoard = [...state.board];
  nextBoard[cellIndex] = role === 'host' ? 'X' : 'O';

  for (const line of TTT_LINES) {
    const [a, b, c] = line;
    if (nextBoard[a] && nextBoard[a] === nextBoard[b] && nextBoard[a] === nextBoard[c]) {
      return {
        nextState: {
          board: nextBoard,
          currentTurn: role,
          winner: role,
          winningLine: line,
        },
        finished: true,
        roundWinner: role,
      };
    }
  }

  if (nextBoard.every((cell) => cell !== null)) {
    return {
      nextState: {
        board: nextBoard,
        currentTurn: role,
        winner: 'draw',
        winningLine: null,
      },
      finished: true,
      roundWinner: 'draw',
    };
  }

  return {
    nextState: {
      board: nextBoard,
      currentTurn: role === 'host' ? 'guest' : 'host',
      winner: null,
      winningLine: null,
    },
    finished: false,
    roundWinner: null,
  };
}

function resolveRpsRound(a: RpsChoice, b: RpsChoice): 'host' | 'guest' | 'draw' {
  if (a === b) return 'draw';
  if (
    (a === 'rock' && b === 'scissors') ||
    (a === 'paper' && b === 'rock') ||
    (a === 'scissors' && b === 'paper')
  ) {
    return 'host';
  }
  return 'guest';
}

export function applyRockPaperScissorsMove(
  state: RockPaperScissorsState,
  role: 'host' | 'guest',
  choice: RpsChoice
): { nextState: RockPaperScissorsState; finished: boolean; roundWinner: 'host' | 'guest' | 'draw' | null } {
  if (state.winner !== null) {
    throw new Error('Match already completed. Request a rematch.');
  }
  if (!['rock', 'paper', 'scissors'].includes(choice)) {
    throw new Error('Invalid choice.');
  }

  let hostChoice = state.hostChoice;
  let guestChoice = state.guestChoice;
  let hostCommitted = state.hostCommitted;
  let guestCommitted = state.guestCommitted;

  if (role === 'host') {
    if (hostCommitted) throw new Error('You already locked in your move for this round.');
    hostChoice = choice;
    hostCommitted = true;
  } else {
    if (guestCommitted) throw new Error('You already locked in your move for this round.');
    guestChoice = choice;
    guestCommitted = true;
  }

  if (!hostCommitted || !guestCommitted || !hostChoice || !guestChoice) {
    return {
      nextState: {
        ...state,
        hostChoice,
        guestChoice,
        hostCommitted,
        guestCommitted,
      },
      finished: false,
      roundWinner: null,
    };
  }

  const rWinner = resolveRpsRound(hostChoice, guestChoice);
  const nextHistory = [
    ...state.history,
    {
      round: state.round,
      hostChoice,
      guestChoice,
      winner: rWinner,
    },
  ];

  const hostWins = nextHistory.filter((h) => h.winner === 'host').length;
  const guestWins = nextHistory.filter((h) => h.winner === 'guest').length;
  const isFinal = state.round >= state.maxRounds || hostWins >= 2 || guestWins >= 2;

  let matchWinner: 'host' | 'guest' | 'draw' | null = null;
  if (isFinal) {
    if (hostWins > guestWins) matchWinner = 'host';
    else if (guestWins > hostWins) matchWinner = 'guest';
    else matchWinner = 'draw';
  }

  return {
    nextState: {
      round: isFinal ? state.round : state.round + 1,
      maxRounds: state.maxRounds,
      hostChoice: isFinal ? hostChoice : null,
      guestChoice: isFinal ? guestChoice : null,
      hostCommitted: isFinal,
      guestCommitted: isFinal,
      lastRoundWinner: rWinner,
      winner: matchWinner,
      history: nextHistory,
    },
    finished: isFinal,
    roundWinner: matchWinner,
  };
}

export function applyConnectFourMove(
  state: ConnectFourState,
  role: 'host' | 'guest',
  col: number
): { nextState: ConnectFourState; finished: boolean; roundWinner: 'host' | 'guest' | 'draw' | null } {
  if (state.winner !== null) {
    throw new Error('Game round is already finished.');
  }
  if (state.currentTurn !== role) {
    throw new Error('Not your turn.');
  }
  if (!Number.isInteger(col) || col < 0 || col > 6) {
    throw new Error('Invalid column.');
  }

  const board = state.board.map((row) => [...row]);
  let targetRow = -1;
  for (let r = 5; r >= 0; r--) {
    if (board[r][col] === null) {
      targetRow = r;
      break;
    }
  }
  if (targetRow === -1) {
    throw new Error('Selected column is full.');
  }

  const token = role === 'host' ? 'R' : 'Y';
  board[targetRow][col] = token;

  // Check 4-in-a-row across 4 directions
  const directions = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];

  for (const [dr, dc] of directions) {
    const cells: Array<[number, number]> = [[targetRow, col]];
    for (const sign of [1, -1]) {
      let r = targetRow + dr * sign;
      let c = col + dc * sign;
      while (r >= 0 && r < 6 && c >= 0 && c < 7 && board[r][c] === token) {
        cells.push([r, c]);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (cells.length >= 4) {
      return {
        nextState: {
          board,
          currentTurn: role,
          winner: role,
          winningCells: cells.slice(0, 4),
        },
        finished: true,
        roundWinner: role,
      };
    }
  }

  const isDraw = board[0].every((cell) => cell !== null);
  if (isDraw) {
    return {
      nextState: {
        board,
        currentTurn: role,
        winner: 'draw',
        winningCells: null,
      },
      finished: true,
      roundWinner: 'draw',
    };
  }

  return {
    nextState: {
      board,
      currentTurn: role === 'host' ? 'guest' : 'host',
      winner: null,
      winningCells: null,
    },
    finished: false,
    roundWinner: null,
  };
}

export function applyQuizMove(
  state: MultiplayerQuizState,
  role: 'host' | 'guest',
  payload: { action: 'answer' | 'next'; answerIndex?: number }
): { nextState: MultiplayerQuizState; finished: boolean; roundWinner: 'host' | 'guest' | 'draw' | null } {
  if (state.finished) {
    throw new Error('Quiz already completed.');
  }

  if (payload.action === 'next') {
    if (state.revealedCorrectIndex === null) {
      throw new Error('Both players must answer before advancing.');
    }
    const nextIdx = state.currentQuestionIndex + 1;
    if (nextIdx >= QUIZ_BANK.length) {
      let winner: 'host' | 'guest' | 'draw' = 'draw';
      if (state.hostPoints > state.guestPoints) winner = 'host';
      else if (state.guestPoints > state.hostPoints) winner = 'guest';
      return {
        nextState: {
          ...state,
          finished: true,
          winner,
        },
        finished: true,
        roundWinner: winner,
      };
    }
    const nextQ = QUIZ_BANK[nextIdx];
    return {
      nextState: {
        ...state,
        currentQuestionIndex: nextIdx,
        question: {
          id: nextQ.id,
          category: nextQ.category,
          question: nextQ.question,
          options: nextQ.options,
        },
        hostAnswer: null,
        guestAnswer: null,
        revealedCorrectIndex: null,
      },
      finished: false,
      roundWinner: null,
    };
  }

  const idx = payload.answerIndex;
  if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx > 3) {
    throw new Error('Invalid answer option.');
  }

  let hostAnswer = state.hostAnswer;
  let guestAnswer = state.guestAnswer;
  if (role === 'host') {
    if (hostAnswer !== null) throw new Error('Answer already submitted.');
    hostAnswer = idx;
  } else {
    if (guestAnswer !== null) throw new Error('Answer already submitted.');
    guestAnswer = idx;
  }

  if (hostAnswer === null || guestAnswer === null) {
    return {
      nextState: {
        ...state,
        hostAnswer,
        guestAnswer,
      },
      finished: false,
      roundWinner: null,
    };
  }

  const bankQ = QUIZ_BANK[state.currentQuestionIndex];
  const hostPoints = state.hostPoints + (hostAnswer === bankQ.correctIndex ? 10 : 0);
  const guestPoints = state.guestPoints + (guestAnswer === bankQ.correctIndex ? 10 : 0);
  const isLastQuestion = state.currentQuestionIndex >= QUIZ_BANK.length - 1;

  let winner: 'host' | 'guest' | 'draw' | null = null;
  if (isLastQuestion) {
    if (hostPoints > guestPoints) winner = 'host';
    else if (guestPoints > hostPoints) winner = 'guest';
    else winner = 'draw';
  }

  return {
    nextState: {
      ...state,
      hostAnswer,
      guestAnswer,
      hostPoints,
      guestPoints,
      revealedCorrectIndex: bankQ.correctIndex,
      finished: isLastQuestion,
      winner,
    },
    finished: isLastQuestion,
    roundWinner: winner,
  };
}
