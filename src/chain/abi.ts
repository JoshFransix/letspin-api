export const SPIN_THE_WHEEL_ABI = [
  'event RoomCreated(uint256 indexed roomId, uint8 roomSize, uint256 betAmount, uint256 timestamp)',
  'event PlayerJoined(uint256 indexed roomId, address indexed player, uint8 character, string nickname, uint8 currentPlayers, uint256 timestamp)',
  'event GameStarted(uint256 indexed roomId, uint8 totalPlayers, uint256 totalPot, uint256 timestamp)',
  'event RandomnessRequested(uint256 indexed roomId, uint256 indexed requestId, uint256 timestamp)',
  'event GameCompleted(uint256 indexed roomId, address indexed winner, uint256 payout, uint256 feeAmount, uint256 timestamp)',
  'event NicknameSet(address indexed player, string nickname, uint256 timestamp)',
  'function placeBet(uint8 roomSize, uint8 character) payable',
  'function setMyNickName(string nickname)',
  'function getPlayerNickname(address player) view returns (string)',
  'function getAllRoomConfigs() view returns (tuple(uint8 roomSize, uint256 betAmount, bool isActive)[])',
  'function getRoomInfo(uint256 roomId) view returns (uint8 roomSize, uint256 betAmount, uint8 status, uint8 currentPlayers, uint256 totalPot, address winner, address[] players)',
  'function getCaracterInRoom(uint256 roomId) view returns (tuple(address wallet, uint8 character, string nickname, uint256 joinedAt)[])',
] as const;
