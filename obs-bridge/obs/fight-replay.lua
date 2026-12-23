--[[
fight-replay.lua  -  Instant replay for the robot-fight event (OBS Studio 30+ on Windows)

One hotkey ("Fight replay: save and cue"):
  1. Saves the OBS Replay Buffer (the last N seconds of Program).
  2. Loads the saved clip into the Media Source "Replay Clip" (muted).
  3. Puts the scene "07 Replay" into Preview (Studio Mode only; never straight to Program).
When the operator takes 07 Replay to Program:
  pass 1 - the whole clip at normal speed,
  pass 2 - the last few seconds again in slow motion, with the "Replay Slow Badge" source shown.
After pass 2 the last frame holds until the operator switches scene.

Setup: Tools -> Scripts -> + -> this file. Then Settings -> Hotkeys -> "Fight replay: save and cue".
]]

obs = obslua

local cfg = {
  media = "Replay Clip",
  scene = "07 Replay",
  badge = "Replay Slow Badge",
  slow_pct = 50,
  slow_last = 6,
  to_preview = true,
}

local hotkey_id = obs.OBS_INVALID_HOTKEY_ID
local waiting_save = false
local pass = 0          -- 0 idle, 1 normal pass, 2 slow pass
local clip_ms = 0       -- duration of the loaded clip, read at the end of pass 1

local function log(msg) obs.script_log(obs.LOG_INFO, "[fight-replay] " .. msg) end
local function warn(msg) obs.script_log(obs.LOG_WARNING, "[fight-replay] " .. msg) end

-- Run fn once on the next tick (signal callbacks arrive on other threads).
local function later(ms, fn)
  local function once()
    obs.remove_current_callback()
    fn()
  end
  obs.timer_add(once, ms)
end

local function with_source(name, fn)
  local src = obs.obs_get_source_by_name(name)
  if src == nil then
    warn("source not found: " .. name)
    return
  end
  fn(src)
  obs.obs_source_release(src)
end

local function set_badge(on)
  if cfg.badge == "" then return end
  local src = obs.obs_get_source_by_name(cfg.badge)
  if src ~= nil then
    obs.obs_source_set_enabled(src, on)
    obs.obs_source_release(src)
  end
end

local function set_speed(src, pct)
  local st = obs.obs_data_create()
  obs.obs_data_set_int(st, "speed_percent", pct)
  obs.obs_source_update(src, st)
  obs.obs_data_release(st)
end

local function last_replay_path()
  local rb = obs.obs_frontend_get_replay_buffer_output()
  if rb == nil then return nil end
  local cd = obs.calldata_create()
  local ph = obs.obs_output_get_proc_handler(rb)
  obs.proc_handler_call(ph, "get_last_replay", cd)
  local path = obs.calldata_string(cd, "path")
  obs.calldata_destroy(cd)
  obs.obs_output_release(rb)
  return path
end

---------------------------------------------------------------- playback passes

local function start_slow()
  with_source(cfg.media, function(src)
    pass = 2
    set_speed(src, cfg.slow_pct)
    obs.obs_source_media_restart(src)
    set_badge(true)
    local seek = clip_ms - cfg.slow_last * 1000
    if seek > 0 then
      later(150, function()
        with_source(cfg.media, function(s) obs.obs_source_media_set_time(s, seek) end)
      end)
    end
    log("slow-motion pass")
  end)
end

local function on_media_ended(_cd)
  later(1, function()
    if pass == 1 then
      start_slow()
    else
      pass = 0
      set_badge(false)
      log("replay finished (last frame holds)")
    end
  end)
end

local function on_activate(_cd)
  later(1, function()
    with_source(cfg.media, function(src)
      pass = 1
      clip_ms = 0
      set_badge(false)
      set_speed(src, 100)
      obs.obs_source_media_restart(src)
      log("normal-speed pass")
    end)
  end)
end

-- Capture the clip length before pass 1 ends (needed to seek in pass 2).
local function remember_duration()
  if pass ~= 1 then return end
  local src = obs.obs_get_source_by_name(cfg.media)
  if src ~= nil then
    local d = obs.obs_source_media_get_duration(src)
    if d and d > 0 then clip_ms = d end
    obs.obs_source_release(src)
  end
end

local function hook_signals(src)
  local sh = obs.obs_source_get_signal_handler(src)
  obs.signal_handler_disconnect(sh, "media_ended", on_media_ended)
  obs.signal_handler_connect(sh, "media_ended", on_media_ended)
  obs.signal_handler_disconnect(sh, "activate", on_activate)
  obs.signal_handler_connect(sh, "activate", on_activate)
end

---------------------------------------------------------------- save and cue

local function load_last_replay()
  local path = last_replay_path()
  if path == nil or path == "" then
    warn("replay saved but no file path returned")
    return
  end
  with_source(cfg.media, function(src)
    local st = obs.obs_data_create()
    obs.obs_data_set_bool(st, "is_local_file", true)
    obs.obs_data_set_string(st, "local_file", path)
    obs.obs_data_set_int(st, "speed_percent", 100)
    obs.obs_data_set_bool(st, "looping", false)
    obs.obs_data_set_bool(st, "restart_on_activate", true)
    obs.obs_data_set_bool(st, "close_when_inactive", true)
    obs.obs_data_set_bool(st, "clear_on_media_end", false)
    obs.obs_source_update(src, st)
    obs.obs_data_release(st)
    obs.obs_source_set_muted(src, true)
    hook_signals(src)
    -- Already on air (replay scene in Program): the new clip starts now as pass 1.
    if obs.obs_source_active(src) then
      pass = 1
      clip_ms = 0
      obs.obs_source_media_restart(src)
    else
      pass = 0
    end
    set_badge(false)
    log("loaded " .. path)
  end)
  if cfg.to_preview and obs.obs_frontend_preview_program_mode_active() then
    with_source(cfg.scene, function(sc) obs.obs_frontend_set_current_preview_scene(sc) end)
  end
end

local function on_hotkey(pressed)
  if not pressed then return end
  if not obs.obs_frontend_replay_buffer_active() then
    warn("Replay Buffer is not running - press Start Replay Buffer in Controls")
    return
  end
  waiting_save = true
  obs.obs_frontend_replay_buffer_save()
end

local function on_frontend_event(event)
  if event == obs.OBS_FRONTEND_EVENT_REPLAY_BUFFER_SAVED and waiting_save then
    waiting_save = false
    load_last_replay()
  end
end

---------------------------------------------------------------- script plumbing

function script_description()
  return "<b>Fight replay</b><br>One hotkey saves the Replay Buffer, loads it into the replay Media Source "
    .. "and cues the replay scene in Preview. On air it plays at normal speed, then the last seconds in slow motion."
end

function script_properties()
  local p = obs.obs_properties_create()
  obs.obs_properties_add_text(p, "media", "Media Source (replay clip)", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "scene", "Replay scene", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "badge", "Slow-motion badge source (optional)", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_int_slider(p, "slow_pct", "Slow-motion speed (%)", 10, 100, 5)
  obs.obs_properties_add_int(p, "slow_last", "Slow motion replays the last N seconds", 2, 30, 1)
  obs.obs_properties_add_bool(p, "to_preview", "Cue the replay scene in Preview when ready")
  return p
end

function script_defaults(s)
  obs.obs_data_set_default_string(s, "media", "Replay Clip")
  obs.obs_data_set_default_string(s, "scene", "07 Replay")
  obs.obs_data_set_default_string(s, "badge", "Replay Slow Badge")
  obs.obs_data_set_default_int(s, "slow_pct", 50)
  obs.obs_data_set_default_int(s, "slow_last", 6)
  obs.obs_data_set_default_bool(s, "to_preview", true)
end

function script_update(s)
  cfg.media = obs.obs_data_get_string(s, "media")
  cfg.scene = obs.obs_data_get_string(s, "scene")
  cfg.badge = obs.obs_data_get_string(s, "badge")
  cfg.slow_pct = obs.obs_data_get_int(s, "slow_pct")
  cfg.slow_last = obs.obs_data_get_int(s, "slow_last")
  cfg.to_preview = obs.obs_data_get_bool(s, "to_preview")
  local src = obs.obs_get_source_by_name(cfg.media)
  if src ~= nil then
    hook_signals(src)
    obs.obs_source_release(src)
  end
end

function script_load(s)
  hotkey_id = obs.obs_hotkey_register_frontend("fight_replay.save_cue", "Fight replay: save and cue", on_hotkey)
  local a = obs.obs_data_get_array(s, "fight_replay.hotkey")
  obs.obs_hotkey_load(hotkey_id, a)
  obs.obs_data_array_release(a)
  obs.obs_frontend_add_event_callback(on_frontend_event)
  obs.timer_add(remember_duration, 250)
  -- Hook signals once OBS has finished loading sources.
  later(2000, function()
    local src = obs.obs_get_source_by_name(cfg.media)
    if src ~= nil then
      hook_signals(src)
      obs.obs_source_release(src)
    end
  end)
end

function script_save(s)
  local a = obs.obs_hotkey_save(hotkey_id)
  obs.obs_data_set_array(s, "fight_replay.hotkey", a)
  obs.obs_data_array_release(a)
end

function script_unload()
  obs.timer_remove(remember_duration)
end
