const canvas = document.getElementById('game')
const ctx = canvas.getContext('2d')
const overlay = document.getElementById('overlay')
const overlayKicker = document.getElementById('overlay-kicker')
const overlayTitle = document.getElementById('overlay-title')
const overlayText = document.getElementById('overlay-text')
const overlayBtn = document.getElementById('start')
const pauseBtn = document.getElementById('pause')
const scoreDisplay = document.getElementById('score')
const bestDisplay = document.getElementById('best')
const levelButtons = [...document.querySelectorAll('.level')]

const GRID = 20
const START_LENGTH = 4
const LEVELS = {
    easy: { startSpeed: 4.5, speedStep: 0.15, maxSpeed: 8 },
    medium: { startSpeed: 6.5, speedStep: 0.25, maxSpeed: 13 },
    hard: { startSpeed: 9, speedStep: 0.4, maxSpeed: 17 }
}

let boardPx = 560
let CELL = boardPx / GRID
let backgroundGradient = null
let bodyGradient = null

let currentLevel = 'medium'
let state = 'ready' // 'ready' | 'running' | 'paused' | 'over'
let score = 0
let best = 0
let snake = null
let apple = { x: 10.5, y: 10.5 }
let particles = []
let shake = 0
let beatBest = false
let lastTimestamp = 0

try {
    const savedLevel = localStorage.getItem('snake-level')
    if (savedLevel && LEVELS[savedLevel]) currentLevel = savedLevel
} catch (error) {
    /* storage unavailable - keep the default level */
}

best = loadBest(currentLevel)

function levelConfig() {
    return LEVELS[currentLevel]
}

function loadBest(level) {
    try {
        return Number(localStorage.getItem('snake-best-' + level)) || 0
    } catch (error) {
        return 0
    }
}

function saveBest(level, value) {
    try {
        localStorage.setItem('snake-best-' + level, String(value))
    } catch (error) {
        /* storage unavailable - ignore */
    }
}

/* ---------- Canvas sizing ---------- */

function resize() {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
    boardPx = rect.width
    CELL = boardPx / GRID

    canvas.width = Math.round(boardPx * dpr)
    canvas.height = Math.round(boardPx * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    backgroundGradient = ctx.createRadialGradient(
        boardPx * 0.5, boardPx * 0.32, boardPx * 0.08,
        boardPx * 0.5, boardPx * 0.5, boardPx * 0.78
    )
    backgroundGradient.addColorStop(0, '#0d1728')
    backgroundGradient.addColorStop(1, '#070b14')

    bodyGradient = ctx.createLinearGradient(0, 0, boardPx, boardPx)
    bodyGradient.addColorStop(0, '#7df3c8')
    bodyGradient.addColorStop(0.5, '#34d399')
    bodyGradient.addColorStop(1, '#0ea371')
}

new ResizeObserver(resize).observe(canvas)
window.addEventListener('resize', resize)

/* ---------- Game setup ---------- */

function resetBoard() {
    score = 0
    particles = []
    shake = 0
    beatBest = false
    snake = {
        x: Math.floor(GRID / 2) + 0.5,
        y: Math.floor(GRID / 2) + 0.5,
        dir: { x: 1, y: 0 },
        length: START_LENGTH,
        speed: levelConfig().startSpeed,
        trail: []
    }
    seedTrail()
    spawnApple()
    state = 'ready'
    updateScore()
    updateControls()
    showOverlay('ready')
}

function seedTrail() {
    const points = []
    const step = 0.25
    for (let d = snake.length; d > 0.0001; d -= step) {
        points.push({
            x: snake.x - snake.dir.x * d,
            y: snake.y - snake.dir.y * d
        })
    }
    points.push({ x: snake.x, y: snake.y })

    let distance = 0
    points.forEach((point, index) => {
        if (index > 0) {
            distance += Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y)
        }
        point.d = distance
    })
    snake.trail = points
}

function spawnApple() {
    const occupied = new Set()
    const addCell = (x, y) => occupied.add(Math.floor(x) + ',' + Math.floor(y))

    addCell(snake.x, snake.y)
    for (let d = 0.25; d <= snake.length; d += 0.25) {
        const point = pointBehind(d)
        addCell(point.x, point.y)
    }

    const free = []
    for (let y = 0; y < GRID; y++) {
        for (let x = 0; x < GRID; x++) {
            if (!occupied.has(x + ',' + y)) free.push({ x: x + 0.5, y: y + 0.5 })
        }
    }

    if (free.length === 0) {
        winGame()
        return
    }

    apple = free[Math.floor(Math.random() * free.length)]
}

/* ---------- Trail helpers ---------- */

function appendTrailPoint() {
    const trail = snake.trail
    const last = trail[trail.length - 1]
    const distance = Math.hypot(snake.x - last.x, snake.y - last.y)
    if (distance < 0.0001) return
    trail.push({ x: snake.x, y: snake.y, d: last.d + distance })
}

function trimTrail() {
    const trail = snake.trail
    const cutoff = trail[trail.length - 1].d - (snake.length + 2.5)
    let remove = 0
    while (remove < trail.length - 2 && trail[remove + 1].d <= cutoff) remove++
    if (remove > 0) trail.splice(0, remove)
}

function pointBehind(distance) {
    const trail = snake.trail
    let remaining = distance

    for (let i = trail.length - 1; i > 0; i--) {
        const front = trail[i]
        const back = trail[i - 1]
        const segment = front.d - back.d
        if (remaining <= segment) {
            const t = segment === 0 ? 0 : remaining / segment
            return {
                x: front.x + (back.x - front.x) * t,
                y: front.y + (back.y - front.y) * t
            }
        }
        remaining -= segment
    }

    return { x: trail[0].x, y: trail[0].y }
}

/* ---------- Update ---------- */

function update(dt) {
    snake.x += snake.dir.x * snake.speed * dt
    snake.y += snake.dir.y * snake.speed * dt

    appendTrailPoint()
    trimTrail()

    if (snake.x < 0.44 || snake.x > GRID - 0.44 || snake.y < 0.44 || snake.y > GRID - 0.44) {
        gameOver()
        return
    }

    if (hitsSelf()) {
        gameOver()
        return
    }

    if (Math.hypot(snake.x - apple.x, snake.y - apple.y) < 0.62) {
        eatApple()
    }
}

function hitsSelf() {
    for (let d = 1.1; d <= snake.length; d += 0.3) {
        const point = pointBehind(d)
        if (Math.hypot(point.x - snake.x, point.y - snake.y) < 0.72) return true
    }
    return false
}

function eatApple() {
    score++
    snake.length += 1
    snake.speed = Math.min(levelConfig().maxSpeed, snake.speed + levelConfig().speedStep)

    spawnBurst()
    updateScore()
    spawnApple()
}

function spawnBurst() {
    const cx = apple.x * CELL
    const cy = apple.y * CELL

    for (let i = 0; i < 18; i++) {
        const angle = Math.random() * Math.PI * 2
        const speed = (1.5 + Math.random() * 4.5) * CELL
        const life = 0.45 + Math.random() * 0.35
        particles.push({
            x: cx,
            y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - CELL * 1.2,
            life,
            maxLife: life,
            size: CELL * (0.04 + Math.random() * 0.06),
            color: ['#fb7185', '#fbbf24', '#f97316', '#fda4af'][Math.floor(Math.random() * 4)]
        })
    }
}

function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
        const particle = particles[i]
        particle.life -= dt
        if (particle.life <= 0) {
            particles.splice(i, 1)
            continue
        }
        particle.vy += CELL * 10 * dt
        particle.x += particle.vx * dt
        particle.y += particle.vy * dt
    }
}

/* ---------- State changes ---------- */

function play() {
    if (state === 'over') resetBoard()

    if (state === 'ready' || state === 'paused') {
        state = 'running'
        overlay.hidden = true
        updateControls()
    }
}

function pauseGame() {
    if (state !== 'running') return
    state = 'paused'
    updateControls()
    showOverlay('paused')
}

function togglePause() {
    if (state === 'running') {
        pauseGame()
    } else {
        play()
    }
}

function gameOver() {
    if (state !== 'running') return
    state = 'over'
    shake = 1
    beatBest = score > best
    if (beatBest) {
        best = score
        saveBest(currentLevel, best)
    }
    updateScore()
    updateControls()
    showOverlay('over')
}

function winGame() {
    state = 'over'
    beatBest = score > best
    if (beatBest) {
        best = score
        saveBest(currentLevel, best)
    }
    updateScore()
    updateControls()
    showOverlay('win')
}

function updateScore() {
    scoreDisplay.textContent = score
    bestDisplay.textContent = best
}

function updateControls() {
    pauseBtn.disabled = state !== 'running'

    const locked = state === 'running' || state === 'paused'
    for (const button of levelButtons) {
        button.disabled = locked
        const active = button.dataset.level === currentLevel
        button.classList.toggle('is-active', active)
        button.setAttribute('aria-pressed', String(active))
    }
}

function setLevel(level) {
    if (state === 'running' || state === 'paused') return
    if (!LEVELS[level] || level === currentLevel) return

    currentLevel = level
    try {
        localStorage.setItem('snake-level', currentLevel)
    } catch (error) {
        /* storage unavailable - ignore */
    }

    best = loadBest(currentLevel)

    if (state === 'over') {
        resetBoard()
    } else {
        if (snake) snake.speed = levelConfig().startSpeed
        updateControls()
        updateScore()
    }
}

function showOverlay(kind) {
    overlay.hidden = false

    if (kind === 'ready') {
        overlayKicker.textContent = 'Ready?'
        overlayTitle.textContent = 'SNAKE'
        overlayText.textContent = 'Eat the apples, grow longer, and don\'t bite yourself.'
        overlayBtn.textContent = 'Play'
    } else if (kind === 'paused') {
        overlayKicker.textContent = 'Paused'
        overlayTitle.textContent = `Score ${score}`
        overlayText.textContent = 'Press Space, Escape or Resume to keep going.'
        overlayBtn.textContent = 'Resume'
    } else if (kind === 'over') {
        overlayKicker.textContent = 'Game over'
        overlayTitle.textContent = `Score ${score}`
        overlayText.textContent = beatBest ? 'You set a new best score!' : `Best ${best}`
        overlayBtn.textContent = 'Play again'
    } else if (kind === 'win') {
        overlayKicker.textContent = 'Perfect game'
        overlayTitle.textContent = 'Board cleared!'
        overlayText.textContent = 'You filled the entire board. Unbelievable.'
        overlayBtn.textContent = 'Play again'
    }
}

/* ---------- Drawing ---------- */

function draw(now) {
    ctx.clearRect(0, 0, boardPx, boardPx)
    ctx.fillStyle = backgroundGradient || '#070b14'
    ctx.fillRect(0, 0, boardPx, boardPx)

    drawGrid()

    ctx.save()
    if (shake > 0) {
        const amount = shake * CELL * 0.6
        ctx.translate((Math.random() - 0.5) * amount, (Math.random() - 0.5) * amount)
    }

    // keep the board empty behind the opening overlay
    if (state !== 'ready') {
        drawApple(now)
        drawSnake(now)
    }
    drawParticles()
    ctx.restore()
}

function drawGrid() {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)'
    ctx.lineWidth = 1

    for (let i = 1; i < GRID; i++) {
        const p = i * CELL
        ctx.beginPath()
        ctx.moveTo(p, 0)
        ctx.lineTo(p, boardPx)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(0, p)
        ctx.lineTo(boardPx, p)
        ctx.stroke()
    }
}

function drawSnake(now) {
    const points = []
    const step = 0.18

    for (let d = snake.length; d > 0; d -= step) {
        const point = pointBehind(d)
        points.push({ x: point.x * CELL, y: point.y * CELL })
    }
    const head = { x: snake.x * CELL, y: snake.y * CELL }
    points.push(head)

    if (points.length > 1) {
        ctx.save()
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'

        // soft glow
        ctx.shadowColor = 'rgba(16, 185, 129, 0.5)'
        ctx.shadowBlur = CELL * 0.9
        ctx.strokeStyle = bodyGradient
        ctx.lineWidth = CELL * 0.74
        strokeSmoothPath(points)

        // subtle sheen along the middle of the body
        ctx.shadowBlur = 0
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
        ctx.lineWidth = CELL * 0.22
        strokeSmoothPath(points)

        ctx.restore()
    }

    drawHead(head, now)
}

function strokeSmoothPath(points) {
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y)

    for (let i = 1; i < points.length - 1; i++) {
        const midX = (points[i].x + points[i + 1].x) / 2
        const midY = (points[i].y + points[i + 1].y) / 2
        ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY)
    }

    const last = points[points.length - 1]
    ctx.lineTo(last.x, last.y)
    ctx.stroke()
}

function drawHead(head, now) {
    const radius = CELL * 0.5
    const dir = snake.dir

    ctx.save()
    ctx.shadowColor = 'rgba(52, 211, 153, 0.75)'
    ctx.shadowBlur = CELL * 0.55
    const gradient = ctx.createRadialGradient(
        head.x - radius * 0.35, head.y - radius * 0.45, radius * 0.15,
        head.x, head.y, radius
    )
    gradient.addColorStop(0, '#b9fbd9')
    gradient.addColorStop(0.45, '#4ade80')
    gradient.addColorStop(1, '#16a34a')
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(head.x, head.y, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    const eyeForward = CELL * 0.13
    const eyeSide = CELL * 0.19
    const eyeRadius = CELL * 0.105
    const pupilRadius = CELL * 0.05
    const perpX = -dir.y
    const perpY = dir.x

    for (const side of [-1, 1]) {
        const ex = head.x + dir.x * eyeForward + perpX * eyeSide * side
        const ey = head.y + dir.y * eyeForward + perpY * eyeSide * side

        if (state === 'over') {
            const size = eyeRadius * 0.8
            ctx.strokeStyle = '#052e1a'
            ctx.lineWidth = CELL * 0.05
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(ex - size, ey - size)
            ctx.lineTo(ex + size, ey + size)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(ex + size, ey - size)
            ctx.lineTo(ex - size, ey + size)
            ctx.stroke()
            continue
        }

        ctx.fillStyle = '#f8fafc'
        ctx.beginPath()
        ctx.arc(ex, ey, eyeRadius, 0, Math.PI * 2)
        ctx.fill()

        ctx.fillStyle = '#052e1a'
        ctx.beginPath()
        ctx.arc(
            ex + dir.x * pupilRadius * 0.65,
            ey + dir.y * pupilRadius * 0.65,
            pupilRadius, 0, Math.PI * 2
        )
        ctx.fill()
    }

    // occasional tongue flick
    if (state === 'running' && Math.sin(now * 2.6) > 0.965) {
        const baseX = head.x + dir.x * radius * 0.9
        const baseY = head.y + dir.y * radius * 0.9
        const length = CELL * 0.32
        const tipX = baseX + dir.x * length
        const tipY = baseY + dir.y * length

        ctx.strokeStyle = '#fb7185'
        ctx.lineWidth = CELL * 0.045
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(baseX, baseY)
        ctx.lineTo(tipX, tipY)
        ctx.moveTo(tipX, tipY)
        ctx.lineTo(
            tipX + dir.x * length * 0.35 + perpX * length * 0.25,
            tipY + dir.y * length * 0.35 + perpY * length * 0.25
        )
        ctx.moveTo(tipX, tipY)
        ctx.lineTo(
            tipX + dir.x * length * 0.35 - perpX * length * 0.25,
            tipY + dir.y * length * 0.35 - perpY * length * 0.25
        )
        ctx.stroke()
    }
}

function drawApple(now) {
    const cx = apple.x * CELL
    const cy = apple.y * CELL
    const pulse = 1 + Math.sin(now * 4.5) * 0.06
    const radius = CELL * 0.33 * pulse

    ctx.save()
    ctx.shadowColor = 'rgba(248, 113, 113, 0.8)'
    ctx.shadowBlur = CELL * 0.8
    const gradient = ctx.createRadialGradient(
        cx - radius * 0.35, cy - radius * 0.4, radius * 0.1,
        cx, cy, radius
    )
    gradient.addColorStop(0, '#fecaca')
    gradient.addColorStop(0.35, '#f87171')
    gradient.addColorStop(1, '#b91c1c')
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // leaf
    ctx.save()
    ctx.translate(cx + radius * 0.18, cy - radius * 0.92)
    ctx.rotate(-0.55)
    ctx.fillStyle = '#4ade80'
    ctx.beginPath()
    ctx.ellipse(0, 0, radius * 0.42, radius * 0.18, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // shine
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)'
    ctx.beginPath()
    ctx.arc(cx - radius * 0.32, cy - radius * 0.34, radius * 0.18, 0, Math.PI * 2)
    ctx.fill()
}

function drawParticles() {
    for (const particle of particles) {
        ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife)
        ctx.fillStyle = particle.color
        ctx.beginPath()
        ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
        ctx.fill()
    }
    ctx.globalAlpha = 1
}

/* ---------- Input ---------- */

function setDirection(x, y) {
    if (state !== 'running') return
    if (x === -snake.dir.x && y === -snake.dir.y) return
    snake.dir.x = x
    snake.dir.y = y
}

document.addEventListener('keydown', (event) => {
    const key = event.key

    if (key === ' ' || key === 'Escape' || key === 'p' || key === 'P') {
        event.preventDefault()
        togglePause()
        return
    }

    let x = 0
    let y = 0
    if (key === 'ArrowUp' || key === 'w' || key === 'W') y = -1
    else if (key === 'ArrowDown' || key === 's' || key === 'S') y = 1
    else if (key === 'ArrowLeft' || key === 'a' || key === 'A') x = -1
    else if (key === 'ArrowRight' || key === 'd' || key === 'D') x = 1
    else return

    if (key.startsWith('Arrow')) event.preventDefault()
    setDirection(x, y)
})

overlayBtn.addEventListener('click', () => {
    play()
    overlayBtn.blur()
})

pauseBtn.addEventListener('click', pauseGame)

for (const button of levelButtons) {
    button.addEventListener('click', () => setLevel(button.dataset.level))
}

let swipeStart = null
canvas.addEventListener('pointerdown', (event) => {
    swipeStart = { x: event.clientX, y: event.clientY }
})
canvas.addEventListener('pointerup', (event) => {
    if (!swipeStart) return
    const dx = event.clientX - swipeStart.x
    const dy = event.clientY - swipeStart.y
    swipeStart = null

    if (state !== 'running' || Math.hypot(dx, dy) < 24) return
    if (Math.abs(dx) > Math.abs(dy)) {
        setDirection(Math.sign(dx), 0)
    } else {
        setDirection(0, Math.sign(dy))
    }
})
canvas.addEventListener('pointercancel', () => {
    swipeStart = null
})

document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'running') pauseGame()
})

/* ---------- Main loop ---------- */

function frame(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp
    const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.05)
    lastTimestamp = timestamp

    if (state === 'running') {
        update(dt)
        updateParticles(dt)
    }

    // let the game-over shake die down even while the overlay is showing
    if (shake > 0) shake = Math.max(0, shake - dt * 0.9)

    draw(timestamp / 1000)
    requestAnimationFrame(frame)
}

resize()
resetBoard()
requestAnimationFrame(frame)
