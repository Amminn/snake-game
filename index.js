/*
 * Snake - a small canvas game rendered at 60fps.
 *
 * Coordinates are measured in grid cells, not pixels: the board is GRID x GRID
 * cells, so cell (x, y) covers x..x+1 by y..y+1. The head moves continuously in
 * these cell units and leaves a trail behind it. The body is drawn by sampling
 * that trail at fixed distances behind the head, which is what makes the
 * movement glide instead of jumping from square to square.
 *
 * Game states: 'ready' -> 'running' <-> 'paused' -> 'over' -> 'ready' ...
 */

// Grab all the elements we need once, up front.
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

// The playfield is GRID x GRID cells.
const GRID = 20
// The snake starts with this many cells of body.
const START_LENGTH = 4
// Difficulty settings. Speeds are in cells per second.
const LEVELS = {
    easy: { startSpeed: 4.5, speedStep: 0.15, maxSpeed: 8 },
    medium: { startSpeed: 6.5, speedStep: 0.25, maxSpeed: 13 },
    hard: { startSpeed: 9, speedStep: 0.4, maxSpeed: 17 }
}
// Minimum distance in cells between two turns. Two taps in quick succession
// (up then left) are spaced apart by this much, giving the corner a radius
// instead of folding the head straight back into the neck.
const MIN_TURN_DISTANCE = 1

// Canvas size in CSS pixels and the size of one cell in pixels. Both are
// recalculated by resize() whenever the board changes size.
let boardPx = 560
let CELL = boardPx / GRID
// Gradients are cached here because creating them every frame is wasteful.
let backgroundGradient = null
let bodyGradient = null

// Current game state and score data.
let currentLevel = 'medium'
let state = 'ready' // 'ready' | 'running' | 'paused' | 'over'
let score = 0
let best = 0
// The snake: head position, heading, body length, speed and the trail of
// points it has travelled through (see the trail helpers below).
let snake = null
// Pending heading changes (see setDirection) and how far the head has moved
// since the last one was applied.
let directionQueue = []
let distanceSinceTurn = MIN_TURN_DISTANCE
// The apple position. Apples sit in the middle of a cell, hence the .5 values.
let apple = { x: 10.5, y: 10.5 }
// Short-lived particles created when an apple is eaten.
let particles = []
// Strength of the screen shake after a game over (0 means no shake).
let shake = 0
// True when the last run beat this level's best score.
let beatBest = false
// Timestamp of the previous animation frame, used to compute a frame's dt.
let lastTimestamp = 0

// Restore the last selected level and its best score, if local storage works.
try {
    const savedLevel = localStorage.getItem('snake-level')
    if (savedLevel && LEVELS[savedLevel]) currentLevel = savedLevel
} catch (error) {
    /* storage unavailable - keep the default level */
}

best = loadBest(currentLevel)

// Settings for the currently selected difficulty.
function levelConfig() {
    return LEVELS[currentLevel]
}

// Best scores are stored separately for each difficulty.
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

// Match the canvas bitmap to its CSS size (and the device pixel ratio) so the
// drawing stays crisp on high-DPI screens.
function resize() {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width) return

    // Cap the ratio: rendering at 4x on phones is expensive and not noticeable.
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
    boardPx = rect.width
    CELL = boardPx / GRID

    canvas.width = Math.round(boardPx * dpr)
    canvas.height = Math.round(boardPx * dpr)
    // Draw in CSS pixels from here on; the transform scales for the DPR.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    // Soft radial glow behind the grid.
    backgroundGradient = ctx.createRadialGradient(
        boardPx * 0.5, boardPx * 0.32, boardPx * 0.08,
        boardPx * 0.5, boardPx * 0.5, boardPx * 0.78
    )
    backgroundGradient.addColorStop(0, '#0d1728')
    backgroundGradient.addColorStop(1, '#070b14')

    // Colour ramp used for the snake's body.
    bodyGradient = ctx.createLinearGradient(0, 0, boardPx, boardPx)
    bodyGradient.addColorStop(0, '#7df3c8')
    bodyGradient.addColorStop(0.5, '#34d399')
    bodyGradient.addColorStop(1, '#0ea371')
}

// Keep the canvas in sync when the stage is resized (window resize, zoom, ...).
new ResizeObserver(resize).observe(canvas)
window.addEventListener('resize', resize)

/* ---------- Game setup ---------- */

// Put the game back into its opening state: score 0, snake in the middle,
// fresh apple, and the ready overlay showing.
function resetBoard() {
    score = 0
    particles = []
    shake = 0
    beatBest = false
    directionQueue = []
    distanceSinceTurn = MIN_TURN_DISTANCE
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

// The trail starts as a straight line behind the head so the snake has a body
// before the player moves. Each point also stores the distance travelled so
// far, which lets pointBehind() find a spot at any distance behind the head.
function seedTrail() {
    const points = []
    const step = 0.25

    // Walk backwards from the head (opposite of dir) and sample points.
    for (let d = snake.length; d > 0.0001; d -= step) {
        points.push({
            x: snake.x - snake.dir.x * d,
            y: snake.y - snake.dir.y * d
        })
    }
    points.push({ x: snake.x, y: snake.y })

    // Add the cumulative distance from the tail to each point.
    let distance = 0
    points.forEach((point, index) => {
        if (index > 0) {
            distance += Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y)
        }
        point.d = distance
    })
    snake.trail = points
}

// Place a new apple on a random cell the snake is not occupying.
function spawnApple() {
    // Cells covered by the snake, stored as "x,y" strings so a Set can compare
    // them (objects would only be equal by reference).
    const occupied = new Set()
    const addCell = (x, y) => occupied.add(Math.floor(x) + ',' + Math.floor(y))

    addCell(snake.x, snake.y)
    for (let d = 0.25; d <= snake.length; d += 0.25) {
        const point = pointBehind(d)
        addCell(point.x, point.y)
    }

    // Collect every free cell and pick one at random.
    const free = []
    for (let y = 0; y < GRID; y++) {
        for (let x = 0; x < GRID; x++) {
            if (!occupied.has(x + ',' + y)) free.push({ x: x + 0.5, y: y + 0.5 })
        }
    }

    // No free cell means the snake filled the whole board.
    if (free.length === 0) {
        winGame()
        return
    }

    apple = free[Math.floor(Math.random() * free.length)]
}

/* ---------- Trail helpers ---------- */

/*
 * The snake is not stored as a list of grid cells: it is stored as a polyline
 * of the path its head has followed. `snake.trail` runs from the oldest point
 * to the newest (the head), and each point carries the cumulative distance `d`
 * from the start of the trail. To draw or test the body we ask for the point
 * N cells behind the head.
 */

// Add the head's current position to the trail. Called once per frame.
function appendTrailPoint() {
    const trail = snake.trail
    const last = trail[trail.length - 1]
    const distance = Math.hypot(snake.x - last.x, snake.y - last.y)
    if (distance < 0.0001) return
    trail.push({ x: snake.x, y: snake.y, d: last.d + distance })
}

// Drop trail points that are further back than the snake needs, keeping a
// little margin so a snake that just grew never runs out of trail.
function trimTrail() {
    const trail = snake.trail
    const cutoff = trail[trail.length - 1].d - (snake.length + 2.5)
    let remove = 0
    while (remove < trail.length - 2 && trail[remove + 1].d <= cutoff) remove++
    if (remove > 0) trail.splice(0, remove)
}

// Return the point on the trail that is `distance` cells behind the head.
// It walks backwards through the trail, interpolating inside one segment.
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

// Advance the game by dt seconds. The main loop keeps dt small and only calls
// this while the game is actually running.
function update(dt) {
    // Take the next queued turn once the head has moved far enough since the
    // previous one. Turns happen at the start of a frame, before the move.
    if (directionQueue.length > 0 && distanceSinceTurn >= MIN_TURN_DISTANCE) {
        applyQueuedDirection()
    }

    // Move the head along its heading. Distance = speed (cells/s) * time (s).
    const step = snake.speed * dt
    snake.x += snake.dir.x * step
    snake.y += snake.dir.y * step
    distanceSinceTurn += step

    // Store the new position so the body has a path to follow.
    appendTrailPoint()
    trimTrail()

    // The head must stay inside the board.
    if (snake.x < 0.44 || snake.x > GRID - 0.44 || snake.y < 0.44 || snake.y > GRID - 0.44) {
        gameOver()
        return
    }

    // Running into your own body also ends the run.
    if (hitsSelf()) {
        gameOver()
        return
    }

    // Close enough to the apple's centre to eat it.
    if (Math.hypot(snake.x - apple.x, snake.y - apple.y) < 0.62) {
        eatApple()
    }
}

// Check whether the head has run into the snake's body. The first ~1 cell
// behind the head is skipped because the neck naturally overlaps there, and a
// distance test is used so it matches the rounded body, not raw grid cells.
function hitsSelf() {
    for (let d = 1.1; d <= snake.length; d += 0.3) {
        const point = pointBehind(d)
        if (Math.hypot(point.x - snake.x, point.y - snake.y) < 0.72) return true
    }
    return false
}

// Grow the snake, speed it up a little, and put the next apple on the board.
function eatApple() {
    score++
    snake.length += 1
    snake.speed = Math.min(levelConfig().maxSpeed, snake.speed + levelConfig().speedStep)

    spawnBurst()
    updateScore()
    spawnApple()
}

// Throw a short burst of coloured particles from the apple's position.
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

// Move particles, apply a little gravity and drop the ones that faded out.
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

// Start a new game, resume a paused one, or replay after a game over.
function play() {
    if (state === 'over') resetBoard()

    if (state === 'ready' || state === 'paused') {
        state = 'running'
        overlay.hidden = true
        updateControls()
    }
}

// Pause the running game and show the pause overlay.
function pauseGame() {
    if (state !== 'running') return
    state = 'paused'
    updateControls()
    showOverlay('paused')
}

// Space / Escape / P: pause while running, otherwise start or resume.
function togglePause() {
    if (state === 'running') {
        pauseGame()
    } else {
        play()
    }
}

// End the current run, save the best score and show the game-over card.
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

// The snake filled the whole board - a perfect game.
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

// Push the score and best score into the HUD.
function updateScore() {
    scoreDisplay.textContent = score
    bestDisplay.textContent = best
}

// Keep the pause and difficulty buttons in sync with the current state.
// Difficulty cannot change mid-run, so the level tabs lock while playing.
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

// Switch difficulty. Only allowed before a run starts or after it ends.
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

// Fill and show the overlay card for the given game state.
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
        overlayText.textContent = 'Press Space, Escape or Enter to keep going.'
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

// Draw one frame: background, grid, game actors and effects.
function draw(now) {
    ctx.clearRect(0, 0, boardPx, boardPx)
    ctx.fillStyle = backgroundGradient || '#070b14'
    ctx.fillRect(0, 0, boardPx, boardPx)

    drawGrid()

    ctx.save()
    // Offset the whole scene a little while the game-over shake is active.
    if (shake > 0) {
        const amount = shake * CELL * 0.6
        ctx.translate((Math.random() - 0.5) * amount, (Math.random() - 0.5) * amount)
    }

    // Keep the board empty behind the opening overlay.
    if (state !== 'ready') {
        drawApple(now)
        drawSnake(now)
    }
    drawParticles()
    ctx.restore()
}

// Faint reference lines so the player can judge the grid.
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

// Draw the body by sampling the trail from tail to head, in pixels.
function drawSnake(now) {
    const points = []
    const step = 0.18 // cells between body samples - smaller means smoother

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

// Stroke a smooth curve through the points using quadratic curves between
// segment midpoints. This rounds off the sharp corners of the snake's path.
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

// Draw the head, its eyes, and an occasional tongue flick.
function drawHead(head, now) {
    const radius = CELL * 0.5
    const dir = snake.dir

    // Glowing circle with a light spot in the top-left for a bit of depth.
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

    // Eyes sit forward of the centre, offset sideways using the perpendicular
    // of the direction vector (perpendicular of (x, y) is (-y, x)).
    const eyeForward = CELL * 0.13
    const eyeSide = CELL * 0.19
    const eyeRadius = CELL * 0.105
    const pupilRadius = CELL * 0.05
    const perpX = -dir.y
    const perpY = dir.x

    for (const side of [-1, 1]) {
        const ex = head.x + dir.x * eyeForward + perpX * eyeSide * side
        const ey = head.y + dir.y * eyeForward + perpY * eyeSide * side

        // Dead snake: X eyes.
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

        // White of the eye.
        ctx.fillStyle = '#f8fafc'
        ctx.beginPath()
        ctx.arc(ex, ey, eyeRadius, 0, Math.PI * 2)
        ctx.fill()

        // Pupil, pushed slightly toward the direction of travel.
        ctx.fillStyle = '#052e1a'
        ctx.beginPath()
        ctx.arc(
            ex + dir.x * pupilRadius * 0.65,
            ey + dir.y * pupilRadius * 0.65,
            pupilRadius, 0, Math.PI * 2
        )
        ctx.fill()
    }

    // Occasional tongue flick (a sine wave gate that is true for brief moments).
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
        // Forked tip.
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

// Glowing apple with a gentle pulse, leaf and highlight.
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

    // Small leaf on top.
    ctx.save()
    ctx.translate(cx + radius * 0.18, cy - radius * 0.92)
    ctx.rotate(-0.55)
    ctx.fillStyle = '#4ade80'
    ctx.beginPath()
    ctx.ellipse(0, 0, radius * 0.42, radius * 0.18, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Shine.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)'
    ctx.beginPath()
    ctx.arc(cx - radius * 0.32, cy - radius * 0.34, radius * 0.18, 0, Math.PI * 2)
    ctx.fill()
}

// Fade each particle out over its lifetime.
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

// Apply the oldest queued turn and restart the distance counter.
function applyQueuedDirection() {
    const next = directionQueue.shift()
    snake.dir.x = next.x
    snake.dir.y = next.y
    distanceSinceTurn = 0
}

// Queue a heading change. Repeats and 180-degree turns are ignored because
// they would send the head straight into its own neck. The change is applied
// by update() once enough distance has been travelled (see MIN_TURN_DISTANCE).
function setDirection(x, y) {
    if (state !== 'running') return

    // Compare against the newest pending direction, not the current heading,
    // so a fast up-then-left sequence queues both turns in the right order.
    const last = directionQueue.length > 0
        ? directionQueue[directionQueue.length - 1]
        : snake.dir

    if (x === last.x && y === last.y) return
    if (x === -last.x && y === -last.y) return
    if (directionQueue.length >= 2) return

    directionQueue.push({ x, y })
}

// Keyboard controls: Enter starts, resumes or replays, Space / Escape / P
// toggle pause, arrows or WASD steer. WASD is read from event.code (the
// physical key position) so it keeps working on non-English keyboard layouts.
document.addEventListener('keydown', (event) => {
    const key = event.key
    const code = event.code

    // Space / Enter on a focused button should press that button, not the
    // game. Mouse users get focus moved off the button by its click handler.
    if ((key === ' ' || key === 'Enter') &&
        event.target instanceof Element && event.target.closest('button')) {
        return
    }

    // Enter is a shortcut for the overlay button: Play, Resume, Play again.
    if (key === 'Enter') {
        if (state !== 'running') {
            event.preventDefault()
            play()
        }
        return
    }

    if (key === ' ' || key === 'Escape' || code === 'KeyP' || key === 'p' || key === 'P') {
        event.preventDefault()
        togglePause()
        return
    }

    // Translate the pressed key into a direction vector. WASD is matched by
    // physical position (code) first; the letter check keeps browsers that do
    // not report a code working.
    let x = 0
    let y = 0
    if (key === 'ArrowUp' || code === 'KeyW' || key === 'w' || key === 'W') y = -1
    else if (key === 'ArrowDown' || code === 'KeyS' || key === 's' || key === 'S') y = 1
    else if (key === 'ArrowLeft' || code === 'KeyA' || key === 'a' || key === 'A') x = -1
    else if (key === 'ArrowRight' || code === 'KeyD' || key === 'd' || key === 'D') x = 1
    else return

    // Stop the arrow keys from scrolling the page.
    if (key.startsWith('Arrow')) event.preventDefault()
    setDirection(x, y)
})

// The big overlay button: Play / Resume / Play again.
overlayBtn.addEventListener('click', () => {
    play()
    overlayBtn.blur()
})

// The pause icon in the HUD.
pauseBtn.addEventListener('click', () => {
    pauseGame()
    pauseBtn.blur()
})

// Difficulty tabs.
for (const button of levelButtons) {
    button.addEventListener('click', () => {
        setLevel(button.dataset.level)
        button.blur()
    })
}

// Swipe support for touch screens (and dragging with a mouse). We remember
// where the pointer went down, then compare it with where it came up.
let swipeStart = null
canvas.addEventListener('pointerdown', (event) => {
    swipeStart = { x: event.clientX, y: event.clientY }
})
canvas.addEventListener('pointerup', (event) => {
    if (!swipeStart) return
    const dx = event.clientX - swipeStart.x
    const dy = event.clientY - swipeStart.y
    swipeStart = null

    // Ignore taps and tiny movements so accidental clicks do nothing.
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

// Pause automatically if the player switches to another tab.
document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'running') pauseGame()
})

/* ---------- Main loop ---------- */

// requestAnimationFrame callback. dt is kept in seconds and clamped so that a
// slow frame or a background tab cannot make the snake teleport across the
// board when the page becomes active again.
function frame(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp
    const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.05)
    lastTimestamp = timestamp

    // Only a running game advances; paused/ready/over screens stay still.
    if (state === 'running') {
        update(dt)
        updateParticles(dt)
    }

    // Let the game-over shake die down even while the overlay is showing.
    if (shake > 0) shake = Math.max(0, shake - dt * 0.9)

    // Always redraw so the apple pulse and effects keep animating.
    draw(timestamp / 1000)
    requestAnimationFrame(frame)
}

// Kick everything off.
resize()
resetBoard()
requestAnimationFrame(frame)
