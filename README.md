# snake-game

A modern take on the classic Snake game, built with plain HTML, CSS and JavaScript on `<canvas>`.

## Play

Open `Snake game/index.html` in a browser.

- **Arrow keys / WASD** to steer, or **swipe** on touch screens
- **Space / Escape / P** to pause and resume
- Pick a difficulty at the top: **Easy**, **Medium** or **Hard**
- Eat apples to grow longer and speed up. Don't hit the walls or yourself.

## Features

- Difficulty levels change the starting speed and acceleration, each with its own best score
- Smooth 60fps movement - the snake glides continuously instead of jumping cell by cell
- A proper snake head with eyes that follow the direction of travel, occasional tongue flicks, and a rounded glowing body
- Glowing apple with a pulse, particle bursts when eaten, and a subtle animated feel
- Score and best score (saved in `localStorage` when available)
- Pause, game over and board-cleared states, keyboard and touch controls
- Responsive dark UI with high-DPI canvas rendering
