# Watch data: the "Plateful health" shortcut

A shortcut on your iPhone reads your watch data from Apple Health. It sends a small text file to your private
data repo, and Plateful reads that file. It sends:

- sleep with its stages
- HRV (heart rate variability)
- resting heart rate
- active energy
- workouts

You build it once (about 15–20 minutes), and after that it runs by itself.

Apple only lets Health be read while the phone is unlocked. A timed run that lands while the phone is locked
fails and does no harm. The **Get watch data** button on Plateful's Today runs it on demand.

## 0. A token for the shortcut (2 minutes)

On github.com, go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate
new token**, and set:

- **Name:** Plateful Shortcut
- **Expiration:** 1 year
- **Repository access:** Only select repositories → **plateful-data**
- **Permissions → Repository permissions → Contents:** Read and write

Copy the token; you paste it into the Authorization header in section 2. Keep it out of chats and messages.

It's a separate token from the app's, so you can cancel it alone if you ever need to.

## 1. Make the shortcut

Open **Shortcuts**, tap **+**, and name it exactly **Plateful health** (Plateful's button calls it by that name).

The shortcut has five blocks, one per kind of data. Each block is the same four actions:

1. **Find Health Samples**
2. **Repeat with Each**
3. **Text**, inside the repeat
4. **Add to Variable**, inside the repeat

Add each new block **below End Repeat** of the one before.

**How to put a date into a Text line:**

1. Tap the variable button above the keyboard and choose **Repeat Item**.
2. Tap the blue Repeat Item and choose **Start Date** (or **End Date**).
3. Tap it again and set **Date Format: ISO 8601**.
4. Turn on **Include ISO 8601 Time**.

The lines below use these short names:

- **[Start]** and **[End]**: dates formatted as above.
- **[Value]**, **[Unit]**, **[Type]**: the Repeat Item property of that name.

The `|` is a plain typed character, with no spaces around it.

### Block 1: sleep

1. **Find Health Samples**:
   - Type: **Sleep Analysis**
   - Add Filter: **Start Date · is in the last · 2 days**
2. **Repeat with Each**: its input should say *Health Samples*.
3. **Text**: `sleep|[Start]|[End]|[Value]`
4. **Add to Variable**: name the variable `Lines`. Its input is the Text above.

### Block 2: HRV

1. **Find Health Samples**:
   - Type: **Heart Rate Variability**
   - Filter: **Start Date · is in the last · 2 days**
2. **Repeat with Each**: tap its input and choose this block's **Health Samples**.
3. **Text**: `hrv|[Start]|[Value]`
4. **Add to Variable**: `Lines`

### Block 3: resting heart rate

1. **Find Health Samples**:
   - Type: **Resting Heart Rate**
   - Filter: **Start Date · is in the last · 3 days**
2. **Repeat with Each**: this block's Health Samples.
3. **Text**: `rhr|[Start]|[Value]`
4. **Add to Variable**: `Lines`

### Block 4: active energy

1. **Find Health Samples**:
   - Type: **Active Energy**
   - Filter: **Start Date · is in the last · 3 days**
   - Group By: **Day** (it's under **Show More** if you don't see it)
2. **Repeat with Each**: this block's Health Samples.
3. **Text**: `energy|[Start]|[Value]|[Unit]`
4. **Add to Variable**: `Lines`

### Block 5: workouts

1. **Find Health Samples**:
   - Type: **Workouts**
   - Filter: **Start Date · is in the last · 3 days**
2. **Repeat with Each**: this block's Health Samples.
3. **Text**: `workout|[Start]|[End]|[Type]|[energy]`
   - For **[Type]**, pick whichever property names the activity (Type, Workout Type or Activity).
   - For **[energy]**, pick Active Energy or Total Energy if the list offers one. If it offers neither, end the
     line after [Type].
4. **Add to Variable**: `Lines`

If Workouts isn't in the Type list on your phone, leave this block out and tell the Coach.

## 2. Send it (below the last End Repeat)

1. **Format Date**:
   - Date: **Current Date**
   - Format: **Custom**, then type `yyyy-MM/yyyy-MM-dd-HHmmss`
2. **Text**, two lines:
   - Line 1: `plateful-health 1`
   - Line 2: insert the variable **Lines**
3. **Base64 Encode**:
   - Input: the two-line Text above
   - **Show More → Line Breaks: None**
4. **Get Contents of URL**, URL:
   - Type `https://api.github.com/repos/riongai/plateful-data/contents/health/`
   - Insert **Formatted Date**
   - Type `.txt`
5. In the same action, tap **Show More**:
   - **Method:** PUT
   - **Headers:** add two.
     - `Authorization`: type `Bearer `, with one space after it, then paste your token.
     - `Accept`: `application/vnd.github+json`
   - **Request Body:** JSON, with three Text fields.
     - `message`: `health from watch`
     - `content`: insert **Base64 Encoded**
     - `branch`: `main`

## 3. First run

Tap **▶**. iPhone asks twice:

- **Health access:** turn on every type it lists, then Allow.
- **Connecting to api.github.com:** tap **Always Allow**.

It takes a few seconds. If something's wrong, it stops with a message on screen; send the Coach the words. Never send a
screenshot of the shortcut: it shows your token.

Then tell the Coach the shortcut ran. The Coach checks that the file arrived and reads right.

## 4. Make it run by itself (after the first run works)

**Shortcuts → Automation → + → Time of Day**:

- 10:00, Daily, **Run Immediately**
- Shortcut: **Plateful health**

Add a second one the same way at **21:00**, before the gym. Choose times when your phone is usually in your hand.

## Good to know

- **The shortcut holds your token.** Never share the shortcut. If the phone is lost, delete the token on
  GitHub; the app keeps its own token.
- **Shortcuts syncs through your iCloud,** so your other Apple devices hold a copy of the shortcut and its token.
- **Each run adds one small file** under `health/` in your private data repo. Plateful merges them, so running it
  more often never double-counts.
- **What Plateful does with it:**
  - Today fills in last night's sleep, so the short-day rule runs without typing. What you type yourself always
    wins.
  - Progress shows sleep, resting heart rate, HRV and active energy against your own recent average.
