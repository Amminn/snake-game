const grid = document.querySelector('.grid')
const startButton = document.getElementById('start')
const scoreDisplay = document.getElementById('score')
const messageDisplay = document.getElementById('message')
let squares = []
let currentSnake = [2, 1, 0]
let direction = 1
let lastMoveDirection = 1
const width = 10
let appleIndex = 0
let score = 0
let intervalTime = 1000
const initialIntervalTime = 1000
let speed = 0.9
let timerId = 0
let state = 'idle' // 'idle' | 'running' | 'paused' | 'over'

function createGrid() {
    // create 100 squares and put them in the grid
    for (let i = 0; i < width * width; i++) {
        const square = document.createElement('div')
        square.classList.add('square')
        grid.appendChild(square)
        squares.push(square)
    }
}
createGrid()

function resetGame() {
    // stop any running timer
    clearInterval(timerId)
    timerId = 0
    // remove the snake and the apple from the grid
    currentSnake.forEach(index => squares[index].classList.remove('snake'))
    squares[appleIndex].classList.remove('apple')
    // reset the game state
    currentSnake = [2, 1, 0]
    direction = 1
    lastMoveDirection = 1
    score = 0
    intervalTime = initialIntervalTime
    state = 'idle'
    scoreDisplay.textContent = score
    messageDisplay.textContent = ''
    startButton.textContent = 'Start'
    // draw the starting snake and a new apple
    currentSnake.forEach(index => squares[index].classList.add('snake'))
    generateApple()
}

function startGame() {
    // after game over, a click starts a fresh game
    if (state === 'over') resetGame()

    if (state === 'idle' || state === 'paused') {
        state = 'running'
        startButton.textContent = 'Pause'
        timerId = setInterval(move, intervalTime)
    } else if (state === 'running') {
        clearInterval(timerId)
        state = 'paused'
        startButton.textContent = 'Resume'
    }
}

function move() {
    if (hitsWallOrSnake()) {
        endGame()
        return
    }

    // remember the direction the snake actually moves in
    lastMoveDirection = direction

    // remove the tail and add a new head one square ahead
    const tail = currentSnake.pop()
    squares[tail].classList.remove('snake')
    currentSnake.unshift(currentSnake[0] + direction)
    const head = currentSnake[0]
    const ateApple = squares[head].classList.contains('apple')

    if (ateApple) {
        // remove the apple
        squares[head].classList.remove('apple')
        // keep the tail square so the snake grows
        squares[tail].classList.add('snake')
        currentSnake.push(tail)
        // update the score
        score++
        scoreDisplay.textContent = score
        // speed the snake up, but never past 100ms per move
        intervalTime = Math.max(intervalTime * speed, 100)
        clearInterval(timerId)
        timerId = setInterval(move, intervalTime)
    }

    // show the new head
    squares[head].classList.add('snake')

    if (ateApple) {
        if (currentSnake.length === width * width) {
            winGame()
        } else {
            generateApple()
        }
    }
}

function hitsWallOrSnake() {
    const head = currentSnake[0]

    // walls
    if (direction === 1 && head % width === width - 1) return true // right wall
    if (direction === -1 && head % width === 0) return true // left wall
    if (direction === width && head + width >= width * width) return true // bottom wall
    if (direction === -width && head - width < 0) return true // top wall

    // the snake's own body - the current tail square is free after this move
    const tail = currentSnake[currentSnake.length - 1]
    return squares[head + direction].classList.contains('snake') && head + direction !== tail
}

function endGame() {
    clearInterval(timerId)
    timerId = 0
    state = 'over'
    startButton.textContent = 'Play again'
    messageDisplay.textContent = 'Game over!'
}

function winGame() {
    clearInterval(timerId)
    timerId = 0
    state = 'over'
    startButton.textContent = 'Play again'
    messageDisplay.textContent = 'You win! The board is full!'
}

function generateApple() {
    // only pick a square the snake does not occupy
    const freeSquares = squares.filter(square => !square.classList.contains('snake'))
    if (freeSquares.length === 0) return
    const appleSquare = freeSquares[Math.floor(Math.random() * freeSquares.length)]
    appleIndex = squares.indexOf(appleSquare)
    appleSquare.classList.add('apple')
}

function control(e) {
    let newDirection
    if (e.key === 'ArrowRight') {
        newDirection = 1
    } else if (e.key === 'ArrowUp') {
        newDirection = -width
    } else if (e.key === 'ArrowLeft') {
        newDirection = -1
    } else if (e.key === 'ArrowDown') {
        newDirection = width
    } else {
        return
    }

    // stop the arrow keys from scrolling the page
    e.preventDefault()

    // only read input while the game is running
    if (state !== 'running') return

    // no 180° turns - that would run the snake into its own neck
    if (newDirection === -lastMoveDirection) return

    direction = newDirection
}
document.addEventListener('keydown', control)
startButton.addEventListener('click', startGame)

// show the starting position (and the apple) right away
resetGame()
