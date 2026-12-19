// Starter programs for the code editor.
export const examples = [
  {
    id: "catch",
    title: "Catch game",
    source: `// Catch the falling dots. A and D move the paddle.
sprite paddle = { 0xFF };      // one row of 8 pixels
sprite dot = { 0x80 };         // one pixel

byte score = 0;

void show_score() {
  draw_number(score, 26, 1);   // drawing twice erases: sprites XOR
}

void main() {
  byte px = 28;                // paddle x
  byte dx = random(63);        // dot x: 0-63
  byte dy = 8;                 // dot y
  show_score();
  draw(paddle, px, 30);
  draw(dot, dx, dy);
  while (true) {
    wait(2);
    if (key(KEY_A) && px > 0) {
      draw(paddle, px, 30);    // erase, move, redraw
      px -= 2;
      draw(paddle, px, 30);
    }
    if (key(KEY_D) && px < 56) {
      draw(paddle, px, 30);
      px += 2;
      draw(paddle, px, 30);
    }
    draw(dot, dx, dy);         // erase the dot
    dy++;
    if (dy == 30) {
      show_score();
      if (dx >= px && dx < px + 8) {
        score++;
        beep(3);
      } else {
        score = 0;
        beep(20);
      }
      show_score();
      dx = random(63);
      dy = 8;
    }
    draw(dot, dx, dy);
  }
}
`,
  },
  {
    id: "bounce",
    title: "Bouncing ball",
    source: `// A ball bounces around the 64×32 screen.
sprite ball = {
  0b01100000,
  0b11110000,
  0b11110000,
  0b01100000,
};

void main() {
  byte x = 10, y = 5;
  byte dx = 1, dy = 1;         // 255 is -1 in a byte
  while (true) {
    draw(ball, x, y);
    wait(1);
    draw(ball, x, y);          // erase before moving
    x += dx;
    y += dy;
    if (x == 0 || x == 60) dx = -dx;
    if (y == 0 || y == 28) {
      dy = -dy;
      beep(1);
    }
  }
}
`,
  },
  {
    id: "counter",
    title: "Counter",
    source: `// Counts up forever using the built-in font.
void main() {
  byte n = 0;
  while (true) {
    draw_number(n, 24, 13);
    wait(10);
    draw_number(n, 24, 13);    // erase
    n++;                       // 255 + 1 wraps to 0
  }
}
`,
  },
  {
    id: "keys",
    title: "Key viewer",
    source: `// Press a key: its keypad value (0-F) appears.
void main() {
  byte k = 0;
  draw_digit(k, 30, 13);
  while (true) {
    byte next = wait_key();
    draw_digit(k, 30, 13);     // erase the old digit
    k = next;
    draw_digit(k, 30, 13);
    beep(2);
  }
}
`,
  },
  {
    id: "maths",
    title: "Functions and maths",
    source: `// Functions, a lookup table and software multiply and divide.
byte squares[8];

byte square(byte n) {
  return n * n;
}

byte average(byte a, byte b) {
  return a / 2 + b / 2 + (a & b & 1);
}

void main() {
  byte i;
  for (i = 0; i < 8; i++) squares[i] = square(i);
  draw_number(squares[7], 4, 2);              // 49
  draw_number(average(200, 101), 4, 10);      // 150
  draw_number(255 / 7, 4, 18);                // 36, folded while compiling
  draw_number(squares[5] % 7, 36, 2);         // 25 % 7 = 4
}
`,
  },
];
