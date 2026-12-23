// Display and search only. Eligibility uses the catalog or refreshed team ID.
export const clubs = {
  ARS: ["Arsenal", "e51a35", "ffffff", "f6f6f6"],
  AVL: ["Aston Villa", "8d2446", "91dcfa", "91dcfa"],
  BHA: ["Brighton & Hove Albion", "f7f8fc", "124bdb", "124bdb", "stripe"],
  BOU: ["Bournemouth", "eb2228", "181a25", "20212a", "stripe"],
  BRE: ["Brentford", "ef2027", "ffffff", "ef2027", "stripe"],
  CHE: ["Chelsea", "164ae0", "ffffff"],
  COV: ["Coventry City", "84d3fb", "132c58"],
  CRY: ["Crystal Palace", "1245bb", "eb2530", "134dc9", "stripe"],
  EVE: ["Everton", "1249d7", "ffffff"],
  FUL: ["Fulham", "ffffff", "191e29"],
  HUL: ["Hull City", "ffad17", "151b24", "ffad17", "stripe"],
  IPS: ["Ipswich Town", "1854ca", "f5f8ff", "1545b1"],
  LEE: ["Leeds United", "ffffff", "0a47ba"],
  LIV: ["Liverpool", "d40c23", "ffdc79"],
  MCI: ["Manchester City", "88d7ff", "ffffff"],
  MUN: ["Manchester United", "e5202b", "191f2b"],
  NEW: ["Newcastle United", "121b28", "ffffff", "151d27", "stripe"],
  NFO: ["Nottingham Forest", "ed263e", "ffffff"],
  SUN: ["Sunderland", "fffcf9", "ef2341", "fffcf9", "stripe"],
  TOT: ["Tottenham Hotspur", "fff", "132047"],
};

export function clubName(code) {
  return clubs[code]?.[0] ?? code;
}
