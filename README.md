# Clack Clack 灭霸版

一个跑在 Windows 桌面上的透明桌宠。你打字、点鼠标、摸它，它都会给出反应；两个人格之间还会互相"换班"，换班时带原声台词。

基于 Electron 开发，无边框、透明、置顶、鼠标穿透，只在角色身上接收点击。

![演示](assets/pets/dress.png)

## 功能

**键鼠同步**
- 每敲一个键，人物弹一下；连续快打时身体跟着起伏
- 长按同一个键不会一直抖（做了去抖）
- 点击鼠标、滚轮滚动都会有对应反馈

**互动**
- 点上半身 = 摸头：整个人慢慢左右摇、冒爱心、脸红，说一句话
- 点下半身 = 戳它：先往后一缩躲开，再不乐意地甩两下
- 双击 = 摸头
- 鼠标在它身上滚轮 = 放大缩小（0.55x ~ 1.9x，按屏幕可用高度自动限幅）
- 拖动 = 换位置，松手后记住站位

**换班小剧场**
右键菜单里换角色，会播一段约 4 秒的过场：

1. 浣熊从画面外冲进来，刹车扬起灰尘
2. 立起来骂一句"灭霸你个扎皮！"
3. 灭霸冒汗、掉眼泪、哭着跑走
4. 新角色从左侧入场，说"我回来了～"

台词用的是原片音轨，去掉了全部音效，只保留两句人声。

**待机**
- 每 3~6 秒自己动一下：歪身子、原地蹦、踱两步换位置
- 75 秒没动静就坐下睡着，头上冒 Z，一动键盘就醒

## 环境要求

- Windows 10 / 11
- [Node.js](https://nodejs.org/) 18 或更高
- WebView2 运行时（Windows 11 自带；Windows 10 可能需要单独安装）

## 快速开始

不想用 Git 的话，直接点右上角 **Code → Download ZIP**，解压后双击 `start.bat` 即可，它会自动装依赖并启动。

用命令行：

```bash
git clone https://github.com/Bbai1568/clackclack-mieba.git
cd clackclack-mieba
npm install
npm start
```

如果 `npm install` 很慢，用国内镜像：

```bash
npm install --registry=https://registry.npmmirror.com
```

Windows 用户也可以直接双击 `start.bat`，它会自动装依赖并启动。

## 打包成 exe

```bash
npm install -D electron-builder
npx electron-builder --win --x64
```

产物在 `dist/` 目录下。

## 目录结构

```
clackclack-mieba/
├─ src/
│  ├─ main.js              主进程：窗口、托盘、全局键鼠钩子、命中判定
│  ├─ preload.js           IPC 桥
│  └─ renderer/
│     ├─ index.html        画布 + 页内右键菜单
│     ├─ app.js            渲染层：角色渲染、帧动画、互动、换班时间轴
│     └─ style.css         气泡、灰尘、眼泪、爱心等特效样式
├─ assets/
│  ├─ pets/                角色立绘（透明 PNG）
│  ├─ props/raccoon/       浣熊逐帧序列 + seq.js
│  ├─ audio/               台词音轨
│  └─ icon.ico             图标
├─ package.json
├─ start.bat
└─ README.md
```

## 技术说明

- **透明窗口 + 选择性点击**：窗口本身是透明全屏层，主进程每 55ms 用 `screen.getCursorScreenPoint()` 和渲染层上报的角色矩形做命中判定，只在鼠标压到角色时打开交互，其余区域穿透。
- **角色渲染**：单张高清 PNG 画进 canvas，所有动作（呼吸、摇摆、挤压、后缩）都是整张图做变换，不做局部切割，因此不会出现"两张图叠在一起"的重影。
- **帧序列播放**：浣熊用逐帧 PNG 序列，按底边中点对齐 + 帧间交叉淡入消除跳动。
- **窗口高度**：固定为屏幕可用高度，换角色时不改变窗口尺寸，避免重绘黑屏和裁切。
- **缩放**：滚轮改 CSS 高度，canvas 内部分辨率上限 940px，放大后不糊。

## 自定义

改角色：在 `src/renderer/app.js` 顶部的 `PETS` 里加一项，指定图片路径、显示高度、头部圆心位置即可。

改台词：替换 `assets/audio/` 下的 wav，或改 `src/renderer/app.js` 里 `handover()` 中的时间轴。

## 已知限制

- 目前只支持 Windows（用到了 `uiohook-napi` 这个原生键鼠钩子）
- 全局键盘钩子需要普通权限即可，但部分带反作弊的游戏会屏蔽

## 素材版权说明

代码以 MIT 协议开源。仓库内的角色立绘、音频等演示素材仅用于功能演示，版权归原作者所有，请勿用于商业用途。如果你想做成自己的桌宠，把 `assets/` 换成你自己的素材即可。

## License

MIT
