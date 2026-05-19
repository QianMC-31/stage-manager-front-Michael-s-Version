import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Raycaster, Vector2, Vector3 } from 'three'

/** 拖拽 Gizmo 轴时为 true，禁止画布轨道旋转 */
export const interactionRef = { orbitBlocked: false }

const GIZMO_AXIS_LEN = 1.15
const GIZMO_SHAFT_RADIUS = 0.055
const GIZMO_HIT_RADIUS = 0.14
const AXIS_DIRS = {
  x: new Vector3(1, 0, 0),
  y: new Vector3(0, 1, 0),
  z: new Vector3(0, 0, 1),
}

const MOVE_SPEED = 10
const LOOK_SENS = 0.004
const ORBIT_SPEED = 1.75
const ZOOM_SPEED = 14
const MIN_RADIUS = 0.6
const MAX_RADIUS = 180
const MIN_PHI = 0.08
const MAX_PHI = Math.PI - 0.08
const SCREEN_CENTER = new Vector2(0, 0)
function FlyCamera() {
  const { camera, gl, scene } = useThree()
  const keys = useRef({})
  const orbit = useRef({ theta: 0, phi: Math.PI / 4, radius: 12 })
  const fallbackTarget = useRef(new Vector3(0, 0.5, 0))
  const drag = useRef({ active: false, lastX: 0, lastY: 0 })
  const raycaster = useRef(new Raycaster())
  const offset = useRef(new Vector3())
  const target = useRef(new Vector3())
  const rightAxis = useRef(new Vector3())
  const viewDir = useRef(new Vector3())

  const readOrbitFromFocus = useCallback((focus) => {
    offset.current.copy(camera.position).sub(focus)
    const r = offset.current.length()
    if (r < 0.001) return false
    orbit.current.radius = r
    orbit.current.theta = Math.atan2(offset.current.x, offset.current.z)
    orbit.current.phi = Math.acos(Math.max(-1, Math.min(1, offset.current.y / r)))
    return true
  }, [camera])

  const applyOrbitToCamera = useCallback(
    (focus) => {
      const { radius, theta, phi } = orbit.current
      const sinPhi = Math.sin(phi)
      offset.current.set(
        radius * sinPhi * Math.sin(theta),
        radius * Math.cos(phi),
        radius * sinPhi * Math.cos(theta),
      )
      camera.position.copy(focus).add(offset.current)
      camera.lookAt(focus)
    },
    [camera],
  )

  const getScreenCenterTarget = useCallback(() => {
    raycaster.current.setFromCamera(SCREEN_CENTER, camera)
    const hits = raycaster.current.intersectObjects(scene.children, true)
    for (const hit of hits) {
      if (hit.object.userData?.isGizmo) continue
      if (hit.object.isMesh && hit.distance > 0.05) {
        return target.current.copy(hit.point)
      }
    }
    const dist = Math.max(2, camera.position.distanceTo(fallbackTarget.current))
    viewDir.current.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize()
    return target.current.copy(camera.position).add(viewDir.current.multiplyScalar(dist))
  }, [camera, scene])

  const rotateOrbit = useCallback(
    (deltaTheta, deltaPhi) => {
      const focus = getScreenCenterTarget()
      if (!readOrbitFromFocus(focus)) return
      orbit.current.theta += deltaTheta
      orbit.current.phi = Math.max(MIN_PHI, Math.min(MAX_PHI, orbit.current.phi + deltaPhi))
      applyOrbitToCamera(focus)
      fallbackTarget.current.copy(focus)
    },
    [applyOrbitToCamera, getScreenCenterTarget, readOrbitFromFocus],
  )

  const zoomOrbit = useCallback(
    (deltaRadius) => {
      const focus = getScreenCenterTarget()
      if (!readOrbitFromFocus(focus)) return
      orbit.current.radius = Math.max(
        MIN_RADIUS,
        Math.min(MAX_RADIUS, orbit.current.radius + deltaRadius),
      )
      applyOrbitToCamera(focus)
      fallbackTarget.current.copy(focus)
    },
    [applyOrbitToCamera, getScreenCenterTarget, readOrbitFromFocus],
  )

  useLayoutEffect(() => {
    camera.position.set(9, 7, 9)
    fallbackTarget.current.set(0, 0.5, 0)
    camera.lookAt(fallbackTarget.current)
    readOrbitFromFocus(fallbackTarget.current)
  }, [camera, readOrbitFromFocus])

  useEffect(() => {
    const onKeyDown = (ev) => {
      if (ev.repeat) return
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return
      keys.current[ev.code] = true
    }
    const onKeyUp = (ev) => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return
      keys.current[ev.code] = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  useEffect(() => {
    const el = gl.domElement
    const onPointerDown = (ev) => {
      if (ev.button !== 0) return
      if (interactionRef.orbitBlocked) return
      const rect = el.getBoundingClientRect()
      const mouse = new Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.current.setFromCamera(mouse, camera)
      const hits = raycaster.current.intersectObjects(scene.children, true)
      if (hits.some((h) => h.object.userData?.isGizmo)) return
      drag.current = { active: true, lastX: ev.clientX, lastY: ev.clientY }
      el.setPointerCapture(ev.pointerId)
    }
    const onPointerUp = (ev) => {
      if (interactionRef.orbitBlocked) return
      drag.current.active = false
      try {
        el.releasePointerCapture(ev.pointerId)
      } catch {
        /* ignore */
      }
    }
    const onPointerMove = (ev) => {
      if (interactionRef.orbitBlocked) return
      if (!drag.current.active) return
      const dx = ev.clientX - drag.current.lastX
      const dy = ev.clientY - drag.current.lastY
      drag.current.lastX = ev.clientX
      drag.current.lastY = ev.clientY
      rotateOrbit(-dx * LOOK_SENS, dy * LOOK_SENS)
    }
    const onLostCapture = () => {
      drag.current.active = false
    }
    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerUp)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('lostpointercapture', onLostCapture)
    el.addEventListener('contextmenu', (e) => e.preventDefault())
    return () => {
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointerup', onPointerUp)
      el.removeEventListener('pointercancel', onPointerUp)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('lostpointercapture', onLostCapture)
    }
  }, [gl, rotateOrbit, camera, scene])

  useFrame((_, delta) => {
    const orbitDelta = ORBIT_SPEED * delta
    if (keys.current.KeyQ) rotateOrbit(orbitDelta, 0)
    if (keys.current.KeyE) rotateOrbit(-orbitDelta, 0)
    if (keys.current.KeyR) rotateOrbit(0, -orbitDelta)
    if (keys.current.KeyF) rotateOrbit(0, orbitDelta)

    const zoomDelta = ZOOM_SPEED * delta
    if (keys.current.KeyZ) zoomOrbit(-zoomDelta)
    if (keys.current.KeyX) zoomOrbit(zoomDelta)

    const forward = viewDir.current.set(0, 0, -1).applyQuaternion(camera.quaternion)
    forward.y = 0
    if (forward.lengthSq() > 1e-8) forward.normalize()

    const right = rightAxis.current.set(1, 0, 0).applyQuaternion(camera.quaternion)
    right.y = 0
    if (right.lengthSq() > 1e-8) right.normalize()

    const move = offset.current.set(0, 0, 0)
    if (keys.current.KeyW) move.add(forward)
    if (keys.current.KeyS) move.sub(forward)
    if (keys.current.KeyA) move.sub(right)
    if (keys.current.KeyD) move.add(right)

    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(MOVE_SPEED * delta)
      camera.position.add(move)
      fallbackTarget.current.add(move)
    }
  })

  return null
}

function clientToNdc(clientX, clientY, domElement) {
  const rect = domElement.getBoundingClientRect()
  return new Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  )
}

function axisDragWorldDelta(axis, startClient, currentClient, camera, originWorld, domElement) {
  const axisVec = AXIS_DIRS[axis]
  const origin = new Vector3().fromArray(originWorld)
  const p0 = origin.clone().project(camera)
  const p1 = origin.clone().add(axisVec).project(camera)
  const screenAxis = new Vector2(p1.x - p0.x, p1.y - p0.y)
  if (screenAxis.lengthSq() < 1e-10) return 0
  screenAxis.normalize()

  const startNdc = clientToNdc(startClient.x, startClient.y, domElement)
  const currNdc = clientToNdc(currentClient.x, currentClient.y, domElement)
  const mouseDelta = currNdc.sub(startNdc)

  const dist = camera.position.distanceTo(origin)
  return mouseDelta.dot(screenAxis) * dist * 0.9
}

function GizmoAxis({ axis, color, origin, onDrag }) {
  const { camera, gl } = useThree()
  const dragRef = useRef(null)

  const shaftRot =
    axis === 'x' ? [0, 0, -Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]
  const tipPos =
    axis === 'x'
      ? [GIZMO_AXIS_LEN, 0, 0]
      : axis === 'y'
        ? [0, GIZMO_AXIS_LEN, 0]
        : [0, 0, GIZMO_AXIS_LEN]
  const tipRot =
    axis === 'x'
      ? [0, 0, -Math.PI / 2]
      : axis === 'z'
        ? [Math.PI / 2, 0, 0]
        : [0, 0, 0]

  useEffect(() => {
    const onPointerMove = (ev) => {
      const drag = dragRef.current
      if (!drag || ev.pointerId !== drag.pointerId) return
      const delta = axisDragWorldDelta(
        axis,
        drag.startClient,
        { x: ev.clientX, y: ev.clientY },
        camera,
        drag.startPos,
        gl.domElement,
      )
      const dir = AXIS_DIRS[axis]
      onDrag([
        drag.startPos[0] + dir.x * delta,
        drag.startPos[1] + dir.y * delta,
        drag.startPos[2] + dir.z * delta,
      ])
    }

    const endDrag = (ev) => {
      const drag = dragRef.current
      if (!drag) return
      if (ev && ev.pointerId !== drag.pointerId) return
      try {
        drag.captureTarget?.releasePointerCapture(drag.pointerId)
      } catch {
        /* ignore */
      }
      dragRef.current = null
      interactionRef.orbitBlocked = false
      gl.domElement.style.cursor = ''
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      interactionRef.orbitBlocked = false
    }
  }, [axis, camera, gl, onDrag])

  const onPointerDown = (e) => {
    e.stopPropagation()
    interactionRef.orbitBlocked = true
    gl.domElement.style.cursor = 'grabbing'
    dragRef.current = {
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      startPos: [...origin],
      captureTarget: e.target,
    }
    e.target.setPointerCapture(e.pointerId)
  }

  const matProps = {
    emissive: color,
    emissiveIntensity: 0.4,
    roughness: 0.35,
    metalness: 0.1,
  }

  const shaftPos =
    axis === 'x'
      ? [GIZMO_AXIS_LEN / 2, 0, 0]
      : axis === 'y'
        ? [0, GIZMO_AXIS_LEN / 2, 0]
        : [0, 0, GIZMO_AXIS_LEN / 2]

  const pointerHandlers = {
    onPointerDown,
    onPointerOver: (e) => {
      e.stopPropagation()
      gl.domElement.style.cursor = 'grab'
    },
    onPointerOut: () => {
      if (!dragRef.current) gl.domElement.style.cursor = ''
    },
  }

  return (
    <group>
      <mesh
        rotation={shaftRot}
        position={shaftPos}
        userData={{ isGizmo: true, gizmoAxis: axis }}
        {...pointerHandlers}
      >
        <cylinderGeometry args={[GIZMO_HIT_RADIUS, GIZMO_HIT_RADIUS, GIZMO_AXIS_LEN, 12]} />
        <meshStandardMaterial color={color} transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <mesh rotation={shaftRot} position={shaftPos} userData={{ isGizmo: true }}>
        <cylinderGeometry args={[GIZMO_SHAFT_RADIUS, GIZMO_SHAFT_RADIUS, GIZMO_AXIS_LEN, 12]} />
        <meshStandardMaterial color={color} {...matProps} />
      </mesh>
      <mesh position={tipPos} rotation={tipRot} userData={{ isGizmo: true, gizmoAxis: axis }} {...pointerHandlers}>
        <coneGeometry args={[GIZMO_SHAFT_RADIUS * 2.2, GIZMO_SHAFT_RADIUS * 5, 12]} />
        <meshStandardMaterial color={color} {...matProps} />
      </mesh>
    </group>
  )
}

function MoveGizmo({ position, onPositionChange }) {
  const groupRef = useRef()
  const { camera } = useThree()

  useFrame(() => {
    if (!groupRef.current) return
    const d = camera.position.distanceTo(new Vector3(...position))
    const s = Math.max(0.55, Math.min(2.8, d * 0.14))
    groupRef.current.scale.setScalar(s)
  })

  return (
    <group ref={groupRef} position={position}>
      <GizmoAxis axis="x" color="#e84545" origin={position} onDrag={onPositionChange} />
      <GizmoAxis axis="y" color="#3ecf6e" origin={position} onDrag={onPositionChange} />
      <GizmoAxis axis="z" color="#4a8cff" origin={position} onDrag={onPositionChange} />
    </group>
  )
}

function SceneObject({ item, selected, onSelect }) {
  const emissive = selected ? '#6a5a20' : '#000000'
  const emissiveIntensity = selected ? 0.45 : 0

  const onDoubleClick = useCallback(
    (e) => {
      e.stopPropagation()
      onSelect(item.id)
    },
    [item.id, onSelect],
  )

  if (item.kind === 'plane') {
    const [w, , d] = item.size
    return (
      <mesh
        position={item.position}
        rotation={[-Math.PI / 2, 0, 0]}
        userData={{ selectableId: item.id }}
        onDoubleClick={onDoubleClick}
      >
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial
          color={item.color}
          roughness={0.8}
          metalness={0.05}
          emissive={emissive}
          emissiveIntensity={emissiveIntensity}
        />
      </mesh>
    )
  }

  return (
    <mesh position={item.position} userData={{ selectableId: item.id }} onDoubleClick={onDoubleClick}>
      <boxGeometry args={item.size} />
      <meshStandardMaterial
        color={item.color}
        roughness={0.5}
        metalness={0.08}
        emissive={emissive}
        emissiveIntensity={emissiveIntensity}
      />
    </mesh>
  )
}

function parseNum(v, fallback) {
  const n = Number.parseFloat(String(v).trim())
  return Number.isFinite(n) ? n : fallback
}

const initialObjects = [
  {
    id: 'chair-initial',
    kind: 'box',
    size: [1, 1, 1],
    position: [0, 0.5, 0],
    color: '#d92222',
  },
]

const panelStyle = {
  position: 'absolute',
  top: 12,
  left: 12,
  zIndex: 10,
  width: 280,
  maxHeight: 'calc(100vh - 24px)',
  overflow: 'auto',
  padding: 14,
  borderRadius: 10,
  background: 'rgba(22, 22, 28, 0.88)',
  color: '#e8e6ef',
  fontFamily: 'system-ui, sans-serif',
  fontSize: 13,
  boxShadow: '0 8px 32px rgba(0,0,0,0.35)',
  border: '1px solid rgba(255,255,255,0.08)',
}

const labelStyle = { display: 'block', marginTop: 8, marginBottom: 4, opacity: 0.85 }
const inputRow = { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }
const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid rgba(255,255,255,0.15)',
  background: 'rgba(0,0,0,0.35)',
  color: '#fff',
}

const btnStyle = {
  marginTop: 10,
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: 'none',
  cursor: 'pointer',
  fontWeight: 600,
  fontSize: 13,
}

export default function App() {
  const [objects, setObjects] = useState(initialObjects)
  const [selectedId, setSelectedId] = useState(null)
  const [editMode, setEditMode] = useState(null)

  const [planeW, setPlaneW] = useState('6')
  const [planeD, setPlaneD] = useState('6')
  const [planeH, setPlaneH] = useState('0.02')

  const [boxW, setBoxW] = useState('1')
  const [boxD, setBoxD] = useState('1')
  const [boxH, setBoxH] = useState('1')

  const [moveX, setMoveX] = useState('0')
  const [moveY, setMoveY] = useState('0')
  const [moveZ, setMoveZ] = useState('0')

  const selected = useMemo(() => objects.find((o) => o.id === selectedId) ?? null, [objects, selectedId])

  useEffect(() => {
    if (selected) {
      const [x, y, z] = selected.position
      setMoveX(String(x))
      setMoveY(String(y))
      setMoveZ(String(z))
    }
  }, [selected])

  const addPlane = useCallback(() => {
    const w = Math.max(0.05, parseNum(planeW, 6))
    const d = Math.max(0.05, parseNum(planeD, 6))
    const thicknessHint = parseNum(planeH, 0.02)
    const y = Math.max(0.001, thicknessHint / 2)
    const id = crypto.randomUUID()
    setObjects((prev) => [
      ...prev,
      {
        id,
        kind: 'plane',
        size: [w, thicknessHint, d],
        position: [2 + prev.length * 0.5, y, 2],
        color: '#6d6d72',
      },
    ])
  }, [planeW, planeD, planeH])

  const addBox = useCallback(() => {
    const sx = Math.max(0.05, parseNum(boxW, 1))
    const sy = Math.max(0.05, parseNum(boxH, 1))
    const sz = Math.max(0.05, parseNum(boxD, 1))
    const id = crypto.randomUUID()
    setObjects((prev) => [
      ...prev,
      {
        id,
        kind: 'box',
        size: [sx, sy, sz],
        position: [-1 - (prev.length % 4) * 0.8, sy / 2, 2 + Math.floor(prev.length / 4) * 0.8],
        color: `#${Math.floor(0x404060 + Math.random() * 0x5f5f9f)
          .toString(16)
          .padStart(6, '0')}`,
      },
    ])
  }, [boxW, boxH, boxD])

  const applyMove = useCallback(() => {
    if (!selectedId) return
    const x = parseNum(moveX, 0)
    const y = parseNum(moveY, 0)
    const z = parseNum(moveZ, 0)
    setObjects((prev) =>
      prev.map((o) => (o.id === selectedId ? { ...o, position: [x, y, z] } : o)),
    )
  }, [selectedId, moveX, moveY, moveZ])

  const deleteSelected = useCallback(() => {
    if (!selectedId) return
    setObjects((prev) => prev.filter((o) => o.id !== selectedId))
    setSelectedId(null)
    setEditMode(null)
  }, [selectedId])

  const clearSelection = useCallback(() => {
    setSelectedId(null)
    setEditMode(null)
  }, [])

  const updateSelectedPosition = useCallback(
    (pos) => {
      if (!selectedId) return
      setObjects((prev) =>
        prev.map((o) => (o.id === selectedId ? { ...o, position: pos } : o)),
      )
      setMoveX(String(pos[0]))
      setMoveY(String(pos[1]))
      setMoveZ(String(pos[2]))
    },
    [selectedId],
  )

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        margin: 0,
        padding: 0,
        overflow: 'hidden',
        position: 'fixed',
        inset: 0,
        boxSizing: 'border-box',
      }}
    >
      <div style={panelStyle}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>XPlanner 场景</div>
        <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.45 }}>
          WASD 平移；Q/E 左右转；R/F 上下仰俯；Z/X 缩放；空白处拖拽旋转视角；双击选中后点「移动」拖彩色轴。
        </div>

        <hr style={{ border: 'none', borderTop: '1px solid rgba(255,255,255,0.1)', margin: '14px 0' }} />

        <div style={{ fontWeight: 600, marginBottom: 6 }}>添加平面</div>
        <span style={labelStyle}>宽 × 深（平面大小），高（离地高度 / 防重叠）</span>
        <div style={inputRow}>
          <input style={inputStyle} value={planeW} onChange={(e) => setPlaneW(e.target.value)} placeholder="宽" />
          <input style={inputStyle} value={planeD} onChange={(e) => setPlaneD(e.target.value)} placeholder="深" />
          <input style={inputStyle} value={planeH} onChange={(e) => setPlaneH(e.target.value)} placeholder="高" />
        </div>
        <button type="button" style={{ ...btnStyle, background: '#5b6cff', color: '#fff' }} onClick={addPlane}>
          添加平面
        </button>

        <hr style={{ border: 'none', borderTop: '1px solid rgba(255,255,255,0.1)', margin: '14px 0' }} />

        <div style={{ fontWeight: 600, marginBottom: 6 }}>添加方块</div>
        <span style={labelStyle}>宽(X) × 高(Y) × 深(Z)</span>
        <div style={inputRow}>
          <input style={inputStyle} value={boxW} onChange={(e) => setBoxW(e.target.value)} />
          <input style={inputStyle} value={boxH} onChange={(e) => setBoxH(e.target.value)} />
          <input style={inputStyle} value={boxD} onChange={(e) => setBoxD(e.target.value)} />
        </div>
        <button type="button" style={{ ...btnStyle, background: '#2d9d78', color: '#fff' }} onClick={addBox}>
          添加方块
        </button>

        <hr style={{ border: 'none', borderTop: '1px solid rgba(255,255,255,0.1)', margin: '14px 0' }} />

        <div style={{ fontWeight: 600, marginBottom: 4 }}>选中项</div>
        {selected ? (
          <>
            <div style={{ fontSize: 12, opacity: 0.8, wordBreak: 'break-all' }}>
              {selected.kind === 'plane' ? '平面' : '方块'} · {selected.id.slice(0, 8)}…
            </div>
            <span style={labelStyle}>位置 X / Y / Z</span>
            <div style={inputRow}>
              <input style={inputStyle} value={moveX} onChange={(e) => setMoveX(e.target.value)} />
              <input style={inputStyle} value={moveY} onChange={(e) => setMoveY(e.target.value)} />
              <input style={inputStyle} value={moveZ} onChange={(e) => setMoveZ(e.target.value)} />
            </div>
            <button
              type="button"
              style={{
                ...btnStyle,
                background: editMode === 'move' ? '#e8a020' : '#c27a1a',
                color: '#fff',
                outline: editMode === 'move' ? '2px solid rgba(255,255,255,0.5)' : 'none',
              }}
              onClick={() => setEditMode('move')}
            >
              移动（显示 XYZ 轴）
            </button>
            <button type="button" style={{ ...btnStyle, background: '#8a6a3a', color: '#fff' }} onClick={applyMove}>
              应用位置（手动输入）
            </button>
            <button
              type="button"
              style={{ ...btnStyle, background: '#9a2d3d', color: '#fff' }}
              onClick={deleteSelected}
            >
              删除
            </button>
            <button
              type="button"
              style={{ ...btnStyle, background: 'rgba(255,255,255,0.12)', color: '#ddd' }}
              onClick={clearSelection}
            >
              取消选择
            </button>
          </>
        ) : (
          <div style={{ fontSize: 12, opacity: 0.65 }}>双击场景中的平面或方块进行选中。</div>
        )}
      </div>

      <Canvas
        camera={{ position: [9, 7, 9], fov: 48, near: 0.1, far: 500 }}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          touchAction: 'none',
        }}
        gl={{ antialias: true }}
      >
        <FlyCamera />
        <ambientLight intensity={0.52} />
        <directionalLight position={[12, 16, 10]} intensity={1.1} />

        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
          <planeGeometry args={[48, 48]} />
          <meshStandardMaterial color="#4a4a4e" roughness={0.9} metalness={0.04} />
        </mesh>

        {objects.map((item) => (
          <SceneObject key={item.id} item={item} selected={item.id === selectedId} onSelect={setSelectedId} />
        ))}

        {selected && editMode === 'move' && (
          <MoveGizmo position={selected.position} onPositionChange={updateSelectedPosition} />
        )}
      </Canvas>
    </div>
  )
}
