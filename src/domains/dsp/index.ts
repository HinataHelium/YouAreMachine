/**
 * DSP 基础：连续信号、采样、量化、变换、线性系统、加窗、调制。
 *
 * 和密码学那几章不同，这里的量是实数，没法"逐字节复现"。
 * 所以这一章的域实现主要用于两件事：
 *   1. 关卡里给玩家看的波形与频谱必须是真算出来的
 *   2. 用 DFT 当 FFT 的裁判、用解析解当滤波器的裁判（算法之间互相对拍）
 */

export * from './complex'
export * from './linear'
export * from './modulation'
export * from './quantize'
export * from './transform'
export * from './wave'
export * from './window'
