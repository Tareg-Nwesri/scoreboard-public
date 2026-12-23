--[[
highlight-capture.lua  -  F7 = capture a highlight clip (OBS Studio 30+)

Press the hotkey right after a good moment: 1.5 s later the Replay Buffer is saved, so each clip
holds about 4.5 s before the press and 1.5 s after (with a 6 s buffer). The OBS bridge adds every
saved clip to the Highlights panel and plays the ticked ones as the end-of-match reel.

Replaces fight-replay.lua: remove that one in Tools -> Scripts (the bridge now plays the replays).
Setup: Tools -> Scripts -> + -> this file, then Settings -> Hotkeys -> "Highlight: capture" = F7.
]]

obs = obslua

local delay_ms = 1500
local hotkey_id = obs.OBS_INVALID_HOTKEY_ID
local pending = false

local function save_now()
  obs.remove_current_callback()
  pending = false
  if obs.obs_frontend_replay_buffer_active() then
    obs.obs_frontend_replay_buffer_save()
    obs.script_log(obs.LOG_INFO, "[highlight] clip saved")
  else
    obs.script_log(obs.LOG_WARNING, "[highlight] Replay Buffer is not running - start it under Controls")
  end
end

local function on_hotkey(pressed)
  if not pressed or pending then return end
  pending = true
  obs.timer_add(save_now, delay_ms)
end

function script_description()
  return "<b>Highlight capture</b><br>Hotkey saves the Replay Buffer " .. "after a short delay. The OBS bridge collects the clips for the end-of-match reel."
end

function script_properties()
  local p = obs.obs_properties_create()
  obs.obs_properties_add_int(p, "delay_ms", "Save this long after the press (ms)", 0, 5000, 100)
  return p
end

function script_defaults(s) obs.obs_data_set_default_int(s, "delay_ms", 1500) end
function script_update(s) delay_ms = obs.obs_data_get_int(s, "delay_ms") end

-- The old fight-replay.lua hid the slow-motion badge by disabling its source; the bridge now
-- shows/hides the badge's scene item instead, so make sure the source itself is enabled again.
local function enable_badge()
  obs.remove_current_callback()
  local src = obs.obs_get_source_by_name("Replay Slow Badge")
  if src ~= nil then
    obs.obs_source_set_enabled(src, true)
    obs.obs_source_release(src)
  end
end

function script_load(s)
  obs.timer_add(enable_badge, 2000)
  hotkey_id = obs.obs_hotkey_register_frontend("highlight.capture", "Highlight: capture", on_hotkey)
  local a = obs.obs_data_get_array(s, "highlight.hotkey")
  obs.obs_hotkey_load(hotkey_id, a)
  obs.obs_data_array_release(a)
end

function script_save(s)
  local a = obs.obs_hotkey_save(hotkey_id)
  obs.obs_data_set_array(s, "highlight.hotkey", a)
  obs.obs_data_array_release(a)
end
