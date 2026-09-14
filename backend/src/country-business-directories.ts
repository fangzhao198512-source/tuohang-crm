// Curated from the user's country-directory list. Directory presence is not buyer intent or consent.
export interface CountryBusinessDirectory {
  id: string;
  countryCode: string;
  countryName: string;
  aliases: string[];
  name: string;
  domain: string;
  url: string;
  languages: string[];
  verification: "page_observed" | "index_observed" | "access_limited" | "unverified";
  checkedAt: string | null;
}
const entries: string[][] = [
  [
    "IT",
    "意大利",
    "Italy",
    "PagineGialle",
    "paginegialle.it",
    "it"
  ],
  [
    "ES",
    "西班牙",
    "Spain",
    "Páginas Amarillas",
    "paginasamarillas.es",
    "es"
  ],
  [
    "PT",
    "葡萄牙",
    "Portugal",
    "PAI",
    "pai.pt",
    "pt"
  ],
  [
    "GB",
    "英国",
    "United Kingdom|UK",
    "Yell",
    "yell.com",
    "en"
  ],
  [
    "IE",
    "爱尔兰",
    "Ireland",
    "Golden Pages",
    "goldenpages.ie",
    "en"
  ],
  [
    "AT",
    "奥地利",
    "Austria",
    "Herold",
    "herold.at",
    "de"
  ],
  [
    "CH",
    "瑞士",
    "Switzerland",
    "local.ch",
    "local.ch",
    "de,fr,it"
  ],
  [
    "FI",
    "芬兰",
    "Finland",
    "Finder",
    "finder.fi",
    "fi"
  ],
  [
    "RO",
    "罗马尼亚",
    "Romania",
    "Pagini Aurii",
    "paginiaurii.ro",
    "ro"
  ],
  [
    "SI",
    "斯洛文尼亚",
    "Slovenia",
    "ITIS",
    "itis.si",
    "sl"
  ],
  [
    "HR",
    "克罗地亚",
    "Croatia",
    "Imenik",
    "imenik.hr",
    "hr"
  ],
  [
    "RS",
    "塞尔维亚",
    "Serbia",
    "381info",
    "381info.com",
    "sr"
  ],
  [
    "MY",
    "马来西亚",
    "Malaysia",
    "Yellow Pages",
    "yellowpages.my",
    "ms,en"
  ],
  [
    "SG",
    "新加坡",
    "Singapore",
    "Yellow Pages",
    "yellowpages.com.sg",
    "en"
  ],
  [
    "ID",
    "印度尼西亚",
    "Indonesia|印尼",
    "Yellow Pages",
    "yellowpages.co.id",
    "id"
  ],
  [
    "AE",
    "阿联酋",
    "United Arab Emirates|UAE",
    "Yellow Pages",
    "yellowpages.ae",
    "ar,en"
  ],
  [
    "SA",
    "沙特阿拉伯",
    "Saudi Arabia|沙特",
    "Saudian Yellow Pages",
    "saudianyellowpages.com",
    "ar"
  ],
  [
    "TR",
    "土耳其",
    "Turkey|Türkiye",
    "Yellow Pages",
    "yellowpages.com.tr",
    "tr"
  ],
  [
    "MX",
    "墨西哥",
    "Mexico",
    "Sección Amarilla",
    "seccionamarilla.com.mx",
    "es"
  ],
  [
    "BR",
    "巴西",
    "Brazil",
    "GuiaMais",
    "guiamais.com.br",
    "pt"
  ],
  [
    "AR",
    "阿根廷",
    "Argentina",
    "Páginas Amarillas",
    "paginasamarillas.com.ar",
    "es"
  ],
  [
    "GR",
    "希腊",
    "Greece",
    "XO",
    "xo.gr",
    "el"
  ],
  [
    "BG",
    "保加利亚",
    "Bulgaria",
    "Golden Pages",
    "goldenpages.bg",
    "bg"
  ],
  [
    "LT",
    "立陶宛",
    "Lithuania",
    "Info.lt",
    "info.lt",
    "lt"
  ],
  [
    "LV",
    "拉脱维亚",
    "Latvia",
    "1188",
    "1188.lv",
    "lv"
  ],
  [
    "EE",
    "爱沙尼亚",
    "Estonia",
    "Infoweb",
    "infoweb.ee",
    "et"
  ],
  [
    "UA",
    "乌克兰",
    "Ukraine",
    "UA Region",
    "ua-region.com.ua",
    "uk"
  ],
  [
    "KZ",
    "哈萨克斯坦",
    "Kazakhstan",
    "SPR",
    "spr.kz",
    "kk,ru"
  ],
  [
    "UZ",
    "乌兹别克斯坦",
    "Uzbekistan",
    "Yellow Pages",
    "yellowpages.uz",
    "uz,ru"
  ],
  [
    "IN",
    "印度",
    "India",
    "Justdial",
    "justdial.com",
    "en,hi"
  ],
  [
    "PK",
    "巴基斯坦",
    "Pakistan",
    "PakBD",
    "pakbd.com",
    "en,ur"
  ],
  [
    "BD",
    "孟加拉国",
    "Bangladesh|孟加拉",
    "BD Trade Info",
    "bdtradeinfo.com",
    "en,bn"
  ],
  [
    "ZA",
    "南非",
    "South Africa",
    "Yellow Pages",
    "yellowpages.co.za",
    "en"
  ],
  [
    "NG",
    "尼日利亚",
    "Nigeria",
    "NGEX",
    "ngex.com",
    "en"
  ],
  [
    "KE",
    "肯尼亚",
    "Kenya",
    "Yellow Pages",
    "yellowpageskenya.com",
    "en,sw"
  ]
];
export const COUNTRY_BUSINESS_DIRECTORIES: CountryBusinessDirectory[] = entries.map(
  ([code, country, aliases, name, domain, languages]) => ({
    id: `directory_${code.toLowerCase()}`,
    countryCode: code, countryName: country, aliases: [code, country, ...aliases.split("|")],
    name, domain, url: `https://www.${domain}/`, languages: languages.split(","),
    verification: ["GB", "BR", "MX", "AE"].includes(code) ? "page_observed"
      : code === "IN" ? "index_observed" : code === "MY" ? "access_limited" : "unverified",
    checkedAt: ["GB", "BR", "MX", "AE", "IN", "MY"].includes(code) ? "2026-09-14" : null
  })
);
export function directoriesForCountries(countries: string[]): CountryBusinessDirectory[] {
  const requested = new Set(countries.map(value => value.trim().toLowerCase()));
  return COUNTRY_BUSINESS_DIRECTORIES.filter(item =>
    item.aliases.some(alias => requested.has(alias.toLowerCase())));
}
export function directoryVerificationText(item: CountryBusinessDirectory): string {
  return item.verification === "page_observed" ? "已观察页面（非实时可用性保证）"
    : item.verification === "index_observed" ? "仅检索索引可见，直接访问受限"
    : item.verification === "access_limited" ? "访问受限，需人工核验"
    : "用户提供的网址，尚未核验可用性";
}
