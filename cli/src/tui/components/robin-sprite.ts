export type RobinSprite = ReadonlyArray<readonly [glyphs: string, tones: string]>;

// Each row pairs a cell silhouette with the feather tones of that pose.
export const PERCHED: RobinSprite = [
  ["          ⣀⣀⣤⣤⣀⡀","          gggggg"],
  ["       ⢀⣴╱╱╱╱╱╱╱⠶⣦⡀","       gggggggggggg"],
  ["      ⢀╱╱╱╱╱╱╱╱╱╱╱⠶","      gggggggggsssg"],
  ["   ⢀⣠⣤⠴╱╱╱●╱╱╱╱╱╱╱╱⡄","   kkkkhhhkhooosssss"],
  ["     ⢠╱╱╱╱╱╱╱╱╱╱╱╱╱╱⠶⣤⡀","     ohhhhhhhrrroswmggg"],
  ["     ⠸╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⣆","     ohhhhhhhrrrrowwmmww"],
  ["      ╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⠶⡄","      ohhhhhoorrrrswwmffww"],
  ["      ⠶╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⠶","      loohhhooorrssswwfffw"],
  ["      ⠈⠶╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⠶⣤⣀","      lllllooollllllllllfffff"],
  ["       ⠈⠻⠶╱╱╱╱╱╱╱╱╱╱╱⠶⠛⠁⠉⠛⠛⠶⠶⠶⠄","       lllllllllllllllllfffffff"],
  ["          ⠈⠴⠟⠛⠛⠛⠛⠶⠛⠉","          lfllllllll"],
  ["          ⢀⠖     ⠲⡀","          ff     ff"],
  ["         ⠚⠉⠁     ⠈⠙⠛⠁","         fff     ffff"],
];

// The eye, bill, and leading edge of the throat rotate around the shoulder.
export const NOD_SHALLOW: RobinSprite = [
  ["          ⢀⣀⣤⣤⣀", "          ggggg"],
  ...PERCHED.slice(1, 3),
  ["   ⡀⣀⣤⠖╱╱╱●╱╱╱╱╱╱╱╱⡄", "   kkkkhhhkhooosssss"],
  ...PERCHED.slice(4),
];

export const NOD_HALF: RobinSprite = [
  ["           ⣀⣀⣀⡀", "           gggg"],
  ["        ⣠⣴╱╱╱╱╱╱⠶⣦⡀", "        ggggggggggg"],
  ["       ⣴╱╱╱╱╱╱╱╱╱╱╱⠶", "       gggggggggsssg"],
  ["      ⣰╱╱╱●╱╱╱╱╱╱╱╱⡄", "      ohhhkhooosssss"],
  ["   ⠐⠒⠶⠏╱╱╱╱╱╱╱╱╱╱╱╱╱⠶⣤⡀", "   kkkkhhhhhhrrroswmggg"],
  ...PERCHED.slice(5),
];

export const NOD_LOW: RobinSprite = [
  ["", ""],
  ["          ⣀⣤⣤⣀⡀", "          ggggg"],
  ["        ⣠⣴╱╱╱╱╱⠶⣦", "        ggggggggg"],
  ["       ⢰╱╱╱╱╱╱╱╱╱╱╱⣦", "       gggggggggsssg"],
  ["      ⣴╱╱╱●╱╱╱╱╱╱╱╱╱╱⣄", "      ohhhkhooossssggg"],
  ["   ⠠⣀⣤⠞╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⣆", "   kkkkhhhhhhrrrrowwmmww"],
  ...PERCHED.slice(6),
];

export const CROUCH: RobinSprite = [
  ["",""],
  ["            ⣀⡀","            gg"],
  ["       ⢀⣴⠶╱╱╱╱╱⠶⣦⣄","       ggggggggggg"],
  ["      ⢠╱╱╱╱╱╱╱╱╱╱╱⣇","      gggggggggsssg"],
  ["   ⢀⣀⣤⠴╱╱╱●╱╱╱╱╱╱╱╱⣀","   kkkkhhhkhooosssss"],
  ["   ⠈⠉⢹╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⠶⣄","   kkohhhhhhhrrroowmmww"],
  ["     ⠸╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⠶⣄","     ohhhhhhhorrrrwwmmmww"],
  ["      ╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⠶","      ohhhhhooorrrsswwfffw"],
  ["      ⠸╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱⣦⣤⣀","      lloohoooorllllllllfffff"],
  ["       ⠙⠶╱╱╱╱╱╱╱╱╱╱╱╱╱⠶⠋⠉⠛⠛⠶⠶⠶⠦","       lllllllllllllllllfffffff"],
  ["         ⠈⠙⢛╱⠶⠶⠶⠶⠶⠖⠛⠉","         llllllllllll"],
  ["           ⢸⡇    ⠘⠦","           ff    ff"],
  ["         ⠐⠒⠛      ⠈⠉⠉⠁","         fff      ffff"],
];

export const TURN: RobinSprite = [
  ["",""],
  ["                  ⢀⣀","                  gg"],
  ["              ⣠⣴⠶╲╲╲╲╲⠶⣦⡀","              ggggggggggg"],
  ["             ⣸╲╲╲╲╲╲╲╲╲╲╲⡄","             gsssggggggggg"],
  ["            ⣀╲╲╲╲╲╲╲╲●╲╲╲⠦⣤⣀⡀","            sssssooohkhhhkkkk"],
  ["         ⣠⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⡏⠉⠁","         wwmmwoorrrhhhhhhhokk"],
  ["       ⣠⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠇","       wwmmmwwrrrrohhhhhhho"],
  ["      ⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","      wfffwwssrrrooohhhhho"],
  ["   ⣀⣤⣴╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠇","   fffffllllllllroooohooll"],
  [" ⠴⠶⠶⠶⠛⠛⠉⠙⠶╲╲╲╲╲╲╲╲╲╲╲╲╲⠶⠋"," ffffffflllllllllllllllll"],
  ["           ⠉⠛⠲⠶⠶⠶⠶⠶╲⡛⠋⠁","           llllllllllll"],
  ["             ⠴⠃    ⢸⡇","             ff    ff"],
  ["          ⠈⠉⠉⠁      ⠛⠒⠂","          ffff      fff"],
];

export const LIFT: RobinSprite = [
  ["               ⢀⣀⣤⣤⣤⣄⣀","               ggggggg"],
  ["             ⣠⠶╲╲╲╲╲╲╲╲⣦","             ggggggggggg"],
  ["            ⢰╲╲╲╲╲╲╲╲╲╲╲⠦","            gsssgggooooog"],
  ["            ⢸╲╲╲╲╲╲╲●╲╲╲╲╲⠛⠒","            sssssoohkhhhkkkk"],
  ["⠶⠶⠶⠶⠶⣤⣤⣤⣀⣀⣠⣴╲╲╲╲╲╲╲╲╲╲╲╲╲╲","wwwwwwwwwwggswsorrrhhhhhho"],
  ["⠈⠙⠲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","wwwwwwwwwwmmwworrrrhhhhhho"],
  [" ⠙⠻⠶⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲"," wwwwwwwwmmwwsrrrroohhhhho"],
  ["     ⠺⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶","     wwfffwwsssrrrooohholl"],
  ["     ⢀⠴╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶⠃","     fffflllllllllllllllll"],
  ["  ⢀⣴⠶╲╲⠶⠛⠻⠶╲╲╲╲╲╲╲╲╲╲╲⠶⠛⠁","  fffffffllllllllllllllll"],
  ["  ⠚⠛⠉⠉     ⠈⠉⠛⠛⠛⠛⠛⠛⠋⠹⡇","  ffff     llllllllllf"],
  ["                     ⠲⣄⣀","                     fff"],
  ["                       ⠉","                       f"],
];

export const WINGS_UP: RobinSprite = [
  ["               ⣀⣤⣤⣤⣤⣤⣀","               ggggggg"],
  ["  ⢺╲⠶⣦⣄      ⣴⠶╲╲╲╲╲╲╲╲⣆","  wwwww      ggggggggggg"],
  ["╲⠶⣦╲╲╲╲╲⣦⣀  ⠶╲╲╲╲╲╲╲╲╲╲╲⣆⣀⣀⡀","wwwwwwwwww  gsssggooooookkkk"],
  ["⠈⠻╲╲╲╲╲╲╲╲⠶⣤╲╲╲╲╲╲╲╲●╲╲╲╲⡏⠉⠁","wwwwwwwwwwwwssssooohkhhhkkkk"],
  ["╲⠶⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","wwwwwwwwwwwwsssrrrhhhhhhho"],
  ["⠙⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","wwwwwwwwwwmmwworrrohhhhhho"],
  ["  ⠙⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","  wwwwwwwmmwwsrrrroohhhhoo"],
  ["     ⠉⠙╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶","     wwwffwwwssrrrooooooll"],
  ["       ╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶⠃","       fffllllllllllllllll"],
  ["    ⣠⣴╲╲⠶⠶╲╲╲╲╲╲╲╲╲╲╲╲⠶⠋","    ffffflllllllllllllll"],
  ["   ⠶⠶⠟⠛⠉   ⠉⠙⠛⠻⠛⠛⠛⠛⠛⠋","   fffff   llllllllll"],
  ["",""],
  ["",""],
];

export const WINGS_LEVEL: RobinSprite = [
  ["               ⣀⣠⣤⣤⣤⣤⣀","               ggggggg"],
  ["             ⣠⠶╲╲╲╲╲╲╲╲⣆","             ggggggggggg"],
  ["            ⠴╲╲╲╲╲╲╲╲╲╲╲⣇⣀⣀","            gsssggoooooogkk"],
  ["            ╲╲╲╲╲╲╲╲●╲╲╲╲⠖⠉⠉","            ssssooohkhhhkkkk"],
  ["⣀⣠⣤⣀⣀⣀⣀⣀  ⢀⣴╲╲╲╲╲╲╲╲╲╲╲╲╲╲","wwwwwwww  ggsssrrrhhhhhhho"],
  ["⠛⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","wwwwwwwwwwmmwworrrohhhhhho"],
  [" ⠴⠶⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲"," wwwwwwwwmmwwsrrrroohhhhho"],
  ["    ⠉⠴╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶","    wwwwffwwsssrrrooooooll"],
  ["      ⢈╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶⠃","      wfffllllllllllllllll"],
  ["   ⢀⣠⠶╲╲⠶⠻╲╲╲╲╲╲╲╲╲╲╲╲⠶⠋","   fffffflllllllllllllll"],
  ["  ⠠⠶⠶⠛⠋⠁   ⠈⠉⠛⠛⠛⠛⠛⠛⠛⠋","  ffffff   llllllllll"],
  ["",""],
  ["",""],
];

export const WINGS_DOWN: RobinSprite = [
  ["               ⢀⣠⣤⣤⣤⣤⣀","               ggggggg"],
  ["             ⣠⠶╲╲╲╲╲╲╲╲⣦","             ggggggggggg"],
  ["            ⢰╲╲╲╲╲╲╲╲╲╲╲⠦","            gsssgggoooogg"],
  ["            ╲╲╲╲╲╲╲╲●╲╲╲╲⠖⠛⠛","            sssssoohkhhhkkkk"],
  ["          ⣀⣴╲╲╲╲╲╲╲╲╲╲╲╲╲╲","          gwswsorrrhhhhhho"],
  ["        ⢀⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","        gwmmwworrrohhhhhho"],
  ["       ⢠╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲","       wwmmwwsrrrroohhhhho"],
  ["      ⢰╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶","      wfffwwsssrrrooohholl"],
  ["     ⢀⠴╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶⠃","     fffflllllllllllllllll"],
  ["   ⣠⠶╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲╲⠶⠛⠁","   ffffffllllllllllllllll"],
  ["  ⣸╲⠶⢫╲╲⠲╲⠶⠋⠉⠛⠛⠛⠛⠛⠻⠛⠉","  fffffffffflllllllll"],
  ["  ⠛⠋ ╲╲⠃⠈⠋","  ff fffff"],
  ["     ⠉⠁","     ff"],
];
