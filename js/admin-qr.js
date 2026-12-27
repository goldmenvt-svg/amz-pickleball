// QR code for the referee link, drawn here so the link never goes to an outside service.
// Checked module by module against another encoder in scripts/admin-qr.test.js.

function qrMatrix(text) {
    var specifications = [
        [10, 16],
        [16, 28],
        [26, 44],
        [18, 32, 32],
        [24, 43, 43],
        [16, 27, 27, 27, 27],
        [18, 31, 31, 31, 31],
        [22, 38, 38, 39, 39],
        [22, 36, 36, 36, 37, 37],
        [26, 43, 43, 43, 43, 44]
    ];
    var alignmentPositions = [
        [],
        [6, 18],
        [6, 22],
        [6, 26],
        [6, 30],
        [6, 34],
        [6, 22, 38],
        [6, 24, 42],
        [6, 26, 46],
        [6, 28, 50]
    ];
    var bytes = [];
    var version, specification, capacity, size;
    var data = [], bitLength = 0;
    var blocks = [], checks = [], codewords = [];
    var matrix = [], reserved = [];
    var i, j, k, c, next, count, offset, maximum;
    var generator, root, product, remainder, factor;
    var positions, right, vertical, upward, x, y, bitIndex;
    var mask, candidate, best, bestPenalty = Infinity, score;

    function multiply(a, b) {
        var result = 0;
        while (b !== 0) {
            if (b & 1) {
                result ^= a;
            }
            a <<= 1;
            if (a & 256) {
                a ^= 285;
            }
            b >>>= 1;
        }
        return result;
    }

    function append(value, length) {
        var n;
        for (n = length - 1; n >= 0; n--) {
            if (bitLength % 8 === 0) {
                data.push(0);
            }
            data[data.length - 1] |= ((value >>> n) & 1) << (7 - bitLength % 8);
            bitLength++;
        }
    }

    function setFunction(px, py, dark) {
        matrix[py][px] = !!dark;
        reserved[py][px] = true;
    }

    function finder(cx, cy) {
        var dx, dy, distance;
        for (dy = -4; dy <= 4; dy++) {
            for (dx = -4; dx <= 4; dx++) {
                if (cx + dx >= 0 && cx + dx < size &&
                        cy + dy >= 0 && cy + dy < size) {
                    distance = Math.max(Math.abs(dx), Math.abs(dy));
                    setFunction(cx + dx, cy + dy, distance !== 2 && distance !== 4);
                }
            }
        }
    }

    function alignment(cx, cy) {
        var dx, dy;
        for (dy = -2; dy <= 2; dy++) {
            for (dx = -2; dx <= 2; dx++) {
                setFunction(cx + dx, cy + dy,
                    Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
            }
        }
    }

    function format(target, selectedMask) {
        var rem = selectedMask;
        var bits, n;
        for (n = 0; n < 10; n++) {
            rem = (rem << 1) ^ ((rem >>> 9) * 1335);
        }
        bits = ((selectedMask << 10) | rem) ^ 21522;
        for (n = 0; n <= 5; n++) {
            target[n][8] = !!((bits >>> n) & 1);
        }
        target[7][8] = !!((bits >>> 6) & 1);
        target[8][8] = !!((bits >>> 7) & 1);
        target[8][7] = !!((bits >>> 8) & 1);
        for (n = 9; n < 15; n++) {
            target[8][14 - n] = !!((bits >>> n) & 1);
        }
        for (n = 0; n < 8; n++) {
            target[8][size - 1 - n] = !!((bits >>> n) & 1);
        }
        for (n = 8; n < 15; n++) {
            target[size - 15 + n][8] = !!((bits >>> n) & 1);
        }
        target[size - 8][8] = true;
    }

    function masked(selectedMask, px, py) {
        var p = px * py;
        switch (selectedMask) {
        case 0:
            return (px + py) % 2 === 0;
        case 1:
            return py % 2 === 0;
        case 2:
            return px % 3 === 0;
        case 3:
            return (px + py) % 3 === 0;
        case 4:
            return (Math.floor(py / 2) + Math.floor(px / 3)) % 2 === 0;
        case 5:
            return p % 2 + p % 3 === 0;
        case 6:
            return (p % 2 + p % 3) % 2 === 0;
        default:
            return ((px + py) % 2 + p % 3) % 2 === 0;
        }
    }

    function addHistory(length, history) {
        if (history[0] === 0) {
            length += size;
        }
        history.pop();
        history.unshift(length);
    }

    function finderPenalty(history) {
        var n = history[1];
        var core = n > 0 &&
            history[2] === n &&
            history[3] === n * 3 &&
            history[4] === n &&
            history[5] === n;
        if (!core) {
            return 0;
        }
        return (history[0] >= n * 4 && history[6] >= n ? 40 : 0) +
            (history[6] >= n * 4 && history[0] >= n ? 40 : 0);
    }

    function linePenalty(line) {
        var history = [0, 0, 0, 0, 0, 0, 0];
        var color = false, length = 0, result = 0, n;
        for (n = 0; n < size; n++) {
            if (line[n] === color) {
                length++;
                if (length === 5) {
                    result += 3;
                } else if (length > 5) {
                    result++;
                }
            } else {
                addHistory(length, history);
                if (!color) {
                    result += finderPenalty(history);
                }
                color = line[n];
                length = 1;
            }
        }
        if (color) {
            addHistory(length, history);
            length = 0;
        }
        addHistory(length + size, history);
        return result + finderPenalty(history);
    }

    function penalty(target) {
        var result = 0, dark = 0;
        var column = [], px, py, value;
        for (py = 0; py < size; py++) {
            result += linePenalty(target[py]);
            for (px = 0; px < size; px++) {
                value = target[py][px];
                if (value) {
                    dark++;
                }
                if (px > 0 && py > 0 &&
                        value === target[py][px - 1] &&
                        value === target[py - 1][px] &&
                        value === target[py - 1][px - 1]) {
                    result += 3;
                }
            }
        }
        for (px = 0; px < size; px++) {
            for (py = 0; py < size; py++) {
                column[py] = target[py][px];
            }
            result += linePenalty(column);
        }
        result += Math.floor(
            Math.abs(dark * 20 - size * size * 10) / (size * size)
        ) * 10;
        return result;
    }

    text = String(text);
    for (i = 0; i < text.length; i++) {
        c = text.charCodeAt(i);
        if (c >= 55296 && c <= 56319) {
            next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
            if (next >= 56320 && next <= 57343) {
                c = 65536 + ((c - 55296) << 10) + next - 56320;
                i++;
            } else {
                c = 65533;
            }
        } else if (c >= 56320 && c <= 57343) {
            c = 65533;
        }
        if (c < 128) {
            bytes.push(c);
        } else if (c < 2048) {
            bytes.push(192 | (c >>> 6), 128 | (c & 63));
        } else if (c < 65536) {
            bytes.push(224 | (c >>> 12), 128 | ((c >>> 6) & 63), 128 | (c & 63));
        } else {
            bytes.push(240 | (c >>> 18), 128 | ((c >>> 12) & 63),
                128 | ((c >>> 6) & 63), 128 | (c & 63));
        }
        if (bytes.length > 213) {
            throw Error('Đường dẫn quá dài để tạo mã QR');
        }
    }

    for (version = 1; version <= 10; version++) {
        specification = specifications[version - 1];
        capacity = 0;
        for (i = 1; i < specification.length; i++) {
            capacity += specification[i];
        }
        if (4 + (version < 10 ? 8 : 16) + bytes.length * 8 <= capacity * 8) {
            break;
        }
    }
    if (version > 10) {
        throw Error('Đường dẫn quá dài để tạo mã QR');
    }

    append(4, 4);
    append(bytes.length, version < 10 ? 8 : 16);
    for (i = 0; i < bytes.length; i++) {
        append(bytes[i], 8);
    }
    append(0, Math.min(4, capacity * 8 - bitLength));
    while (bitLength % 8 !== 0) {
        append(0, 1);
    }
    for (i = 0; data.length < capacity; i++) {
        append(i % 2 === 0 ? 236 : 17, 8);
    }

    count = specification[0];
    generator = [1];
    root = 1;
    for (i = 0; i < count; i++) {
        product = [];
        for (j = 0; j <= generator.length; j++) {
            product[j] = 0;
        }
        for (j = 0; j < generator.length; j++) {
            product[j] ^= generator[j];
            product[j + 1] ^= multiply(generator[j], root);
        }
        generator = product;
        root = multiply(root, 2);
    }

    offset = 0;
    maximum = 0;
    for (i = 1; i < specification.length; i++) {
        blocks.push(data.slice(offset, offset + specification[i]));
        offset += specification[i];
        maximum = Math.max(maximum, specification[i]);
        remainder = [];
        for (j = 0; j < count; j++) {
            remainder[j] = 0;
        }
        for (j = 0; j < blocks[i - 1].length; j++) {
            factor = blocks[i - 1][j] ^ remainder[0];
            for (k = 0; k < count - 1; k++) {
                remainder[k] = remainder[k + 1] ^ multiply(generator[k + 1], factor);
            }
            remainder[count - 1] = multiply(generator[count], factor);
        }
        checks.push(remainder);
    }
    for (i = 0; i < maximum; i++) {
        for (j = 0; j < blocks.length; j++) {
            if (i < blocks[j].length) {
                codewords.push(blocks[j][i]);
            }
        }
    }
    for (i = 0; i < count; i++) {
        for (j = 0; j < checks.length; j++) {
            codewords.push(checks[j][i]);
        }
    }

    size = version * 4 + 17;
    for (y = 0; y < size; y++) {
        matrix[y] = [];
        reserved[y] = [];
        for (x = 0; x < size; x++) {
            matrix[y][x] = false;
            reserved[y][x] = false;
        }
    }
    for (i = 0; i < size; i++) {
        setFunction(6, i, i % 2 === 0);
        setFunction(i, 6, i % 2 === 0);
    }
    finder(3, 3);
    finder(size - 4, 3);
    finder(3, size - 4);

    positions = alignmentPositions[version - 1];
    for (i = 0; i < positions.length; i++) {
        for (j = 0; j < positions.length; j++) {
            if ((i === 0 && j === 0) ||
                    (i === 0 && j === positions.length - 1) ||
                    (i === positions.length - 1 && j === 0)) {
                continue;
            }
            alignment(positions[i], positions[j]);
        }
    }

    for (i = 0; i <= 5; i++) {
        reserved[i][8] = true;
    }
    reserved[7][8] = true;
    reserved[8][8] = true;
    reserved[8][7] = true;
    for (i = 9; i < 15; i++) {
        reserved[8][14 - i] = true;
    }
    for (i = 0; i < 8; i++) {
        reserved[8][size - 1 - i] = true;
    }
    for (i = 8; i < 15; i++) {
        reserved[size - 15 + i][8] = true;
    }
    setFunction(8, size - 8, true);
    format(matrix, 0);

    if (version >= 7) {
        remainder = version;
        for (i = 0; i < 12; i++) {
            remainder = (remainder << 1) ^ ((remainder >>> 11) * 7973);
        }
        c = (version << 12) | remainder;
        for (i = 0; i < 18; i++) {
            x = size - 11 + i % 3;
            y = Math.floor(i / 3);
            setFunction(x, y, (c >>> i) & 1);
            setFunction(y, x, (c >>> i) & 1);
        }
    }

    bitIndex = 0;
    upward = true;
    for (right = size - 1; right >= 1; right -= 2) {
        if (right === 6) {
            right = 5;
        }
        for (vertical = 0; vertical < size; vertical++) {
            y = upward ? size - 1 - vertical : vertical;
            for (j = 0; j < 2; j++) {
                x = right - j;
                if (!reserved[y][x]) {
                    matrix[y][x] = bitIndex < codewords.length * 8 &&
                        !!((codewords[Math.floor(bitIndex / 8)] >>>
                            (7 - bitIndex % 8)) & 1);
                    bitIndex++;
                }
            }
        }
        upward = !upward;
    }

    for (mask = 0; mask < 8; mask++) {
        candidate = [];
        for (y = 0; y < size; y++) {
            candidate[y] = matrix[y].slice();
            for (x = 0; x < size; x++) {
                if (!reserved[y][x] && masked(mask, x, y)) {
                    candidate[y][x] = !candidate[y][x];
                }
            }
        }
        format(candidate, mask);
        score = penalty(candidate);
        if (score < bestPenalty) {
            bestPenalty = score;
            best = candidate;
        }
    }
    return best;
}
