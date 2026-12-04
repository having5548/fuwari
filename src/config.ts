import type {
	AntiLeechConfig,
	ExpressiveCodeConfig,
	ImageFallbackConfig,
	LicenseConfig,
	NavBarConfig,
	ProfileConfig,
	SiteConfig,
	UmamiConfig,
} from "./types/config";
import { LinkPreset } from "./types/config";

export const siteConfig: SiteConfig = {
	title: "having5548 Blog",
	subtitle: "一个游戏佬没事干的",
	description:
		"分享网络技术、服务器部署。作者为流转星(Betsy),由having5548创建",

	keywords: [],
	lang: "zh_CN", // 'en', 'zh_CN', 'zh_TW', 'ja', 'ko', 'es', 'th'
	themeColor: {
		hue: 361, // Default hue for the theme color, from 0 to 360. e.g. red: 0, teal: 200, cyan: 250, pink: 345
		fixed: true, // Hide the theme color picker for visitors
		forceDarkMode: true, // Force dark mode and hide theme switcher
	},
	banner: {
		enable: false,
		src: "/xinghui.avif", // Relative to the /src directory. Relative to the /public directory if it starts with '/'

		position: "center", // Equivalent to object-position, only supports 'top', 'center', 'bottom'. 'center' by default
		credit: {
			enable: true, // Display the credit text of the banner image
			text: "Pixiv @chokei", // Credit text to be displayed

			url: "https://img.micostar.cc/random", // (Optional) URL link to the original artwork or artist's page
		},
	},
	background: {
		enable: true, // Enable background image
		src: "https://t.alcy.cc/mp", // 无 JS 时的兜底图（单张）
		// 多图床随机二次元壁纸：按设备方向选择，逐个尝试，失败自动换下一个
		sources: {
			// 电脑 / 平板横屏：横版壁纸
			desktop: [
				"https://t.alcy.cc/pc", // Alcy 二次元图床 · 电脑端（最快最稳，实测 0.3~2.4s）
				"https://www.loliapi.com/acg/pc/", // LoliAPI 二次元壁纸 · 横版 2355x1473
				"https://api.mtyqx.cn/api/random.php", // 樱图 API · 横版 1920x1080
				"https://api.anosu.top/img/?sort=pc", // 樱道图床 · 横版（较慢，最后兜底）
			],
			// 手机 / 平板竖屏：竖版壁纸
			mobile: [
				"https://t.alcy.cc/mp", // Alcy 二次元图床 · 手机端 1280x1748
				"https://www.loliapi.com/acg/pe/", // LoliAPI 二次元壁纸 · 竖版 2480x3508
				"https://api.anosu.top/img/?sort=mp", // 樱道图床 · 竖版（较慢，兜底）
			],
		},
		position: "center", // Background position: 'top', 'center', 'bottom'
		size: "cover", // Background size: 'cover', 'contain', 'auto'
		repeat: "no-repeat", // Background repeat: 'no-repeat', 'repeat', 'repeat-x', 'repeat-y'
		attachment: "fixed", // Background attachment: 'fixed', 'scroll', 'local'
		opacity: 0.5, // Background opacity (0-1)
	},
	toc: {
		enable: true, // Display the table of contents on the right side of the post
		depth: 2, // Maximum heading depth to show in the table, from 1 to 3
	},
	favicon: [
		// Leave this array empty to use the default favicon
		{
			src: "https://cloudflareimg.cdn.sn/i/6a19b3eef23a5_1780069358.jpg", // Path of the favicon, relative to the /public directory
			//   theme: 'light',              // (Optional) Either 'light' or 'dark', set only if you have different favicons for light and dark mode
			//   sizes: '32x32',              // (Optional) Size of the favicon, set only if you have favicons of different sizes
		},
	],
	apps: [],
};

export const navBarConfig: NavBarConfig = {
	links: [
		LinkPreset.Home,
		LinkPreset.Friends,
		LinkPreset.Donate,
		LinkPreset.Api,
	],
};

export const profileConfig: ProfileConfig = {
	avatar: "/images/hvaing.webp", // Relative to the /src directory. Relative to the /public directory if it starts with '/'
	name: "having5548",
	bio: ["爱我所爱，我们是彼此永远的动力"],
	links: [
		{
			name: "GitHub",
			icon: "fa6-brands:github",
			url: "https://github.com/having5548",
		},
		{name: "Email", 
			icon: "fa6-solid:envelope", 
			url: "mailto:website@223910.xyz"
		},
		{
			name: "CeruleanCode",
			icon: "fa6-brands:github",
			url: "https://github.com/CeruleanCode",
		},
		{
			name: "导航站",
			icon: "fa6-solid:compass",
			url: "https://223910.xyz",
		}
	],
};

export const licenseConfig: LicenseConfig = {
	enable: true,
	name: "CC BY-NC-SA 4.0",
	url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};

//图片回退
export const imageFallbackConfig: ImageFallbackConfig = {
	enable: true,
	originalDomain: "img.micostar.cc", // 主力图床 (新项目)
	fallbackDomain: "image.cloudrunmax.top", // R2 备用图床 (旧项目)
};

export const umamiConfig: UmamiConfig = {
	enable: true,
	baseUrl: "https://cloud.umami.is",
	shareId: "KaXVQr9Je9mYGCGU",
	timezone: "Asia/Shanghai",
};

// 防盗链/域名保护配置
export const antiLeechConfig: AntiLeechConfig = {
	enable: true,
	officialSites: [{ url: "https://me.223910.xyz", name: "主站" }],
	debug: false,
	warningTitle: "⚠️ 域名安全警告",
	warningMessage:
		"您可能正在访问非官方网站，存在安全风险！建议跳转到官方网站。",
};

export const googleAnalyticsConfig = {
	enable: true,
	measurementId: "G-68S9RLWRP0",
};

export const expressiveCodeConfig: ExpressiveCodeConfig = {
	theme: "github-dark",
};
