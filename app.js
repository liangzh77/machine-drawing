// 全局变量
const video = document.getElementById('video');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const skeletonCanvas = document.getElementById('skeletonCanvas');
const skeletonCtx = skeletonCanvas.getContext('2d', { willReadFrequently: true });
const statusText = document.getElementById('statusText');
const loading = document.getElementById('loading');

let hands;
let camera;
let isPinching = false;
let lastPoint = null;
let currentColor = '#ff0000';
let brushSize = 8;
let cameraActive = true;
let showHands = true;

// 存储最新的识别结果
let latestHandsResults = null;

// 手势菜单相关
let menuItemHoverTime = null;
let hoveredMenuItem = null;
const HOVER_DURATION = 1000; // 悬停1秒选中


// MediaPipe Hands 的连接定义（21个关键点的连接关系）
const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],           // 拇指
    [0, 5], [5, 6], [6, 7], [7, 8],           // 食指
    [0, 9], [9, 10], [10, 11], [11, 12],      // 中指
    [0, 13], [13, 14], [14, 15], [15, 16],    // 无名指
    [0, 17], [17, 18], [18, 19], [19, 20],    // 小指
    [5, 9], [9, 13], [13, 17]                 // 手掌连接
];

// 画布设置
function setupCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    skeletonCanvas.width = window.innerWidth;
    skeletonCanvas.height = window.innerHeight;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
}

// 获取视频实际显示区域的偏移和尺寸
function getVideoDisplayRect() {
    const videoRect = video.getBoundingClientRect();
    return {
        x: videoRect.left,
        y: videoRect.top,
        width: videoRect.width,
        height: videoRect.height
    };
}

// 转换坐标：从归一化坐标转换到屏幕坐标
function transformCoords(normalizedX, normalizedY) {
    const videoRect = getVideoDisplayRect();
    // 镜像翻转 x 坐标
    const x = videoRect.x + (1 - normalizedX) * videoRect.width;
    const y = videoRect.y + normalizedY * videoRect.height;
    return { x, y };
}

// 初始化摄像头
async function initCamera() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 1280 },
                height: { ideal: 720 }
            }
        });

        video.srcObject = stream;

        // 等待视频元数据加载
        await new Promise((resolve) => {
            video.onloadedmetadata = () => {
                // 调整视频大小以适应屏幕
                const aspectRatio = video.videoWidth / video.videoHeight;
                const screenAspect = window.innerWidth / window.innerHeight;

                if (aspectRatio > screenAspect) {
                    video.style.height = '100vh';
                    video.style.width = 'auto';
                } else {
                    video.style.width = '100vw';
                    video.style.height = 'auto';
                }

                resolve();
            };
        });

        updateStatus('摄像头已启动');
        return true;
    } catch (err) {
        console.error('摄像头访问失败:', err);
        alert('无法访问摄像头，请检查权限设置');
        return false;
    }
}

// 初始化 MediaPipe Hands
function initHandTracking() {
    hands = new Hands({
        locateFile: (file) => {
            return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
        }
    });

    hands.setOptions({
        maxNumHands: 2, // 支持两只手
        modelComplexity: 1,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
    });

    hands.onResults(onHandsResults);
}


// 计算两点之间的距离
function getDistance(point1, point2) {
    const dx = point1.x - point2.x;
    const dy = point1.y - point2.y;
    return Math.sqrt(dx * dx + dy * dy);
}

// 检测捏合手势（食指和拇指）
function detectPinch(landmarks) {
    // 食指指尖 (8) 和 拇指指尖 (4)
    const thumbTip = landmarks[4];
    const indexTip = landmarks[8];

    const distance = getDistance(thumbTip, indexTip);

    // 如果距离小于某个阈值，认为是捏合
    return distance < 0.05;
}

// 绘制所有骨骼
function drawAllSkeletons() {
    // 清空骨骼画布
    skeletonCtx.clearRect(0, 0, skeletonCanvas.width, skeletonCanvas.height);

    if (showHands && latestHandsResults) {
        // 绘制所有检测到的手
        if (Array.isArray(latestHandsResults)) {
            latestHandsResults.forEach(handLandmarks => {
                drawHandSkeleton(handLandmarks);
            });
        } else {
            drawHandSkeleton(latestHandsResults);
        }
    }
}

// 绘制手部骨骼
function drawHandSkeleton(landmarks) {
    // 绘制连接线
    skeletonCtx.strokeStyle = '#00ffff';
    skeletonCtx.lineWidth = 3;

    HAND_CONNECTIONS.forEach(([start, end]) => {
        const startPoint = landmarks[start];
        const endPoint = landmarks[end];

        const pos1 = transformCoords(startPoint.x, startPoint.y);
        const pos2 = transformCoords(endPoint.x, endPoint.y);

        skeletonCtx.beginPath();
        skeletonCtx.moveTo(pos1.x, pos1.y);
        skeletonCtx.lineTo(pos2.x, pos2.y);
        skeletonCtx.stroke();
    });

    // 绘制关键点
    landmarks.forEach((landmark, index) => {
        const pos = transformCoords(landmark.x, landmark.y);

        if (index === 0) {
            skeletonCtx.fillStyle = '#ff0000';
        } else if (index === 4 || index === 8) {
            skeletonCtx.fillStyle = '#ffff00';
        } else if (index % 4 === 0) {
            skeletonCtx.fillStyle = '#00ff00';
        } else {
            skeletonCtx.fillStyle = '#00ffff';
        }

        skeletonCtx.beginPath();
        skeletonCtx.arc(pos.x, pos.y, index === 0 ? 8 : 5, 0, 2 * Math.PI);
        skeletonCtx.fill();
    });
}


// 检测食指是否在某个元素上
function isPointOnElement(x, y, element) {
    const rect = element.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

// 处理手部追踪结果
function onHandsResults(results) {
    // 存储所有手的数据用于绘制
    latestHandsResults = results.multiHandLandmarks || null;

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        // 使用第一只手进行画图
        const firstHand = results.multiHandLandmarks[0];

        // 检测捏合用于画图或选择菜单
        const pinching = detectPinch(firstHand);
        const indexTip = firstHand[8];

        const pos = transformCoords(indexTip.x, indexTip.y);

        // 检查食指是否在菜单项上
        const menuItems = [
            ...document.querySelectorAll('.color-box'),
            ...document.querySelectorAll('.size-box'),
            ...document.querySelectorAll('[data-shape]'),
            ...document.querySelectorAll('.action-button')
        ];

        let onMenuItem = null;
        for (const item of menuItems) {
            if (isPointOnElement(pos.x, pos.y, item)) {
                onMenuItem = item;
                break;
            }
        }

        if (onMenuItem) {
            // 检查当前项是否已经选中
            const isAlreadySelected = onMenuItem.classList.contains('selected');

            // 在菜单项上
            if (onMenuItem !== hoveredMenuItem) {
                // 新的菜单项
                if (hoveredMenuItem) {
                    clearItemProgress(hoveredMenuItem);
                }
                hoveredMenuItem = onMenuItem;
                menuItemHoverTime = Date.now();
                onMenuItem.style.transform = 'scale(1.1)';

                // 只有未选中的项才显示进度圈
                if (!isAlreadySelected) {
                    addProgressCircle(onMenuItem);
                }
            } else {
                // 只有未选中的项才更新进度圈和执行选择
                if (!isAlreadySelected) {
                    // 更新进度圈
                    const elapsed = Date.now() - menuItemHoverTime;
                    updateProgressCircle(onMenuItem, elapsed / HOVER_DURATION);

                    // 悬停1秒后自动选择
                    if (elapsed >= HOVER_DURATION) {
                        selectMenuItem(onMenuItem);
                        clearItemProgress(onMenuItem);
                        hoveredMenuItem = null;
                        menuItemHoverTime = null;
                    }
                }
            }

            // 在菜单上时重置画图状态，避免松开手后继续画
            if (isPinching) {
                lastPoint = null;
                isPinching = false;
            }
        } else {
            // 不在菜单项上，正常画图
            if (hoveredMenuItem) {
                clearItemProgress(hoveredMenuItem);
                hoveredMenuItem = null;
                menuItemHoverTime = null;
            }

            if (pinching) {
                // 普通画图模式
                updateStatus('正在画图 ✏️', true);

                if (isPinching && lastPoint) {
                    ctx.strokeStyle = currentColor;
                    ctx.lineWidth = brushSize;
                    ctx.beginPath();
                    ctx.moveTo(lastPoint.x, lastPoint.y);
                    ctx.lineTo(pos.x, pos.y);
                    ctx.stroke();
                }

                lastPoint = { x: pos.x, y: pos.y };
                isPinching = true;
            } else {
                if (isPinching) {
                    lastPoint = null;
                }
                isPinching = false;
            }
        }
    } else {
        latestHandsResults = null;
        isPinching = false;
        lastPoint = null;

        if (hoveredMenuItem) {
            hoveredMenuItem.style.transform = '';
            hoveredMenuItem = null;
            menuItemHoverTime = null;
        }
    }

    drawAllSkeletons();
}

// 添加进度圈
function addProgressCircle(item) {
    // 检查是否已经有进度圈
    if (item.querySelector('.hover-progress')) {
        return;
    }

    const progressDiv = document.createElement('div');
    progressDiv.className = 'hover-progress';

    const radius = 17; // 圆的半径 (40px容器,直径34,半径17)
    const circumference = 2 * Math.PI * radius;

    progressDiv.innerHTML = `
        <svg viewBox="0 0 40 40">
            <circle cx="20" cy="20" r="${radius}"
                    style="stroke-dasharray: ${circumference}; stroke-dashoffset: ${circumference};">
            </circle>
        </svg>
    `;

    item.appendChild(progressDiv);
}

// 更新进度圈
function updateProgressCircle(item, progress) {
    const circle = item.querySelector('.hover-progress circle');
    if (!circle) return;

    const radius = 17;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (progress * circumference);

    circle.style.strokeDashoffset = offset;
}

// 清除进度圈
function clearItemProgress(item) {
    const progress = item.querySelector('.hover-progress');
    if (progress) {
        progress.remove();
    }
    item.style.transform = '';
}

// 选择菜单项
function selectMenuItem(item) {
    if (item.classList.contains('color-box')) {
        // 选择颜色
        document.querySelectorAll('.color-box').forEach(box => box.classList.remove('selected'));
        item.classList.add('selected');
        currentColor = item.dataset.color;
        updateStatus(`颜色已切换`);
    } else if (item.classList.contains('size-box') && item.dataset.size) {
        // 选择粗细
        document.querySelectorAll('.size-box').forEach(box => box.classList.remove('selected'));
        item.classList.add('selected');
        brushSize = parseInt(item.dataset.size);
        updateStatus(`画笔粗细: ${brushSize}px`);
    } else if (item.id === 'clearBtn') {
        // 清空画布
        clearCanvas();
    }
}


// 更新状态显示
function updateStatus(text, pinching = false) {
    statusText.textContent = text;
    statusText.className = pinching ? 'pinching' : '';
}

// 清空画布
function clearCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    updateStatus('画布已清空');
}


// 保存图片（直接下载,不弹窗）
function saveDrawing() {
    // 创建临时 canvas 包含背景
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = canvas.width;
    tempCanvas.height = canvas.height;
    const tempCtx = tempCanvas.getContext('2d');

    // 绘制白色背景
    tempCtx.fillStyle = 'white';
    tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

    // 绘制画布内容
    tempCtx.drawImage(canvas, 0, 0);

    // 生成唯一文件名（使用时间戳确保不重名）
    const now = new Date();
    const timestamp = now.getFullYear() +
                     String(now.getMonth() + 1).padStart(2, '0') +
                     String(now.getDate()).padStart(2, '0') + '_' +
                     String(now.getHours()).padStart(2, '0') +
                     String(now.getMinutes()).padStart(2, '0') +
                     String(now.getSeconds()).padStart(2, '0');

    // 直接下载
    const link = document.createElement('a');
    link.download = `hand-drawing-${timestamp}.png`;
    link.href = tempCanvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    updateStatus('图片已保存');
}

// 切换摄像头
function toggleCamera() {
    const btn = event.target;
    if (cameraActive) {
        video.style.opacity = '0';
        btn.textContent = '📷 显示摄像头';
        cameraActive = false;
    } else {
        video.style.opacity = '0.3';
        btn.textContent = '📷 关闭摄像头';
        cameraActive = true;
    }
}

// 控制面板事件监听
document.getElementById('bgOpacity').addEventListener('input', (e) => {
    const opacity = parseInt(e.target.value) / 100;
    video.style.opacity = opacity;
    document.getElementById('opacityValue').textContent = e.target.value;
});

document.getElementById('showHands').addEventListener('change', (e) => {
    showHands = e.target.checked;
    drawAllSkeletons();
});

// 窗口大小改变时重新设置画布
window.addEventListener('resize', () => {
    // 保存当前画布内容
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    setupCanvas();
    // 恢复画布内容
    ctx.putImageData(imageData, 0, 0);
});

// 启动摄像头帧处理
async function startCamera() {
    camera = new Camera(video, {
        onFrame: async () => {
            // 每帧处理手部追踪
            await hands.send({ image: video });
        },
        width: 1280,
        height: 720
    });

    await camera.start();
}

// 主初始化函数
async function init() {
    try {
        console.log('开始初始化...');
        setupCanvas();
        console.log('画布设置完成');

        updateStatus('正在启动摄像头...');
        const cameraOk = await initCamera();
        console.log('摄像头状态:', cameraOk);

        if (!cameraOk) {
            loading.innerHTML = '<h2>摄像头启动失败</h2><p>请检查浏览器权限</p>';
            return;
        }

        updateStatus('正在加载手部追踪模型...');

        // 检查 MediaPipe Hands 库是否加载
        if (typeof Hands === 'undefined') {
            console.error('MediaPipe Hands 库未加载');
            loading.innerHTML = '<h2>库加载失败</h2><p>请检查网络连接或刷新页面</p>';
            return;
        }

        console.log('MediaPipe Hands 库已加载');

        updateStatus('正在初始化手部追踪...');
        initHandTracking();
        console.log('手部追踪初始化完成');

        // 检查 Camera 工具是否加载
        if (typeof Camera === 'undefined') {
            console.error('Camera 工具未加载');
            loading.innerHTML = '<h2>Camera 工具未加载</h2><p>请检查网络连接或刷新页面</p>';
            return;
        }

        updateStatus('正在启动摄像头处理...');
        console.log('开始启动摄像头处理...');
        await startCamera();

        loading.classList.add('hidden');
        updateStatus('准备就绪！张开手指，捏合以画图 ✋');
        console.log('初始化完成！');
    } catch (error) {
        console.error('初始化错误:', error);
        loading.innerHTML = `<h2>初始化失败</h2><p>${error.message}</p>`;
    }
}

// 页面加载完成后初始化
window.addEventListener('load', () => {
    console.log('页面加载完成，开始初始化');
    init();
});
