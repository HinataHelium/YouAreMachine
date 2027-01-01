/**
 * 游玩声明。
 *
 * 放在首页最上方、板块之前 —— 玩家进场前就该知道自己在签什么。
 * 语气不用软化：这个游戏的枯燥是设计出来的，藏起来反而像欺骗。
 */
export function Notice() {
  return (
    <section className="notice">
      <header className="notice-head">
        <span className="notice-badge">游玩声明</span>
        <span className="notice-sub">请先读完这一段，再决定要不要开始</span>
      </header>

      <p className="notice-lead">这不是一个「点点点就能通关」的游戏。</p>

      <p>
        你会真的坐下来，一格一格填 16 个字节，一轮一轮走完 10 轮，一块一块接 16 个块。有人形容它像
        <strong>手算 2^65536</strong> —— 明明知道机器一秒钟就能出结果， 但这一遍必须由你的手完成。
      </p>

      <p>
        这份枯燥是刻意的。本作的全部意义，就在于你没有走捷径：
        屏幕上每一个中间值，都是你自己推出来的，不是动画演给你看的。
      </p>

      <ol className="notice-list">
        <li>
          <strong>一次一关。</strong>一关 10–25 分钟，中途觉得烦是正常的，别连着刷。
        </li>
        <li>
          <strong>机器规模的部分可以授权代做。</strong>FFT、逆回放、HMAC 这类整段运算可以按下代做键
          —— 但必须由你显式授权，并逐次记进复盘账本；手填的中间值没有代做键。
        </li>
        <li>
          <strong>如果你只是想「了解」AES，读维基百科更快。</strong>
          只有想在某个瞬间真正知道机器内部发生了什么，这条路才值得走。
        </li>
      </ol>

      <p className="notice-foot">还愿意点进去的话 —— 欢迎，挑一个板块开始。</p>
    </section>
  )
}
